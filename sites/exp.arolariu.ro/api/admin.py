"""Admin UI for viewing and editing the configuration snapshot."""

from __future__ import annotations

import base64
import json
import logging
import os

from fastapi import APIRouter, Header, Request, Response
from fastapi.responses import HTMLResponse, JSONResponse
from starlette.concurrency import run_in_threadpool

from config.catalog import get_build_time_targets_by_key
from config.emulator import LOCAL_LABEL, persist_emulator_value, scalar_to_text
from config.loader import get_config, refresh_config
from config.settings import get_runtime_infra_mode
from runtime.clients import get_client_registry_snapshot
from security.authz import AZURE_INFRA_MODE, LOCAL_INFRA_MODES

logger = logging.getLogger(__name__)

router = APIRouter()


def _get_infra_mode() -> str:
    return get_runtime_infra_mode()


def _get_tenant_id() -> str:
    return os.getenv("AZURE_TENANT_ID", "") or os.getenv("WEBSITE_AUTH_AAD_ALLOWED_TENANTS", "")


def _get_client_id() -> str:
    """Return the Entra App Registration client ID for MSAL popup login.

    Checks EXP_ENTRA_APP_CLIENT_ID first, then falls back to the Easy Auth
    provider's client ID (MICROSOFT_PROVIDER_AUTHENTICATION_CLIENT_ID) which
    is auto-set by App Service when Easy Auth is configured.
    """
    return os.getenv("EXP_ENTRA_APP_CLIENT_ID", "") or os.getenv("MICROSOFT_PROVIDER_AUTHENTICATION_CLIENT_ID", "")


def _is_azure_mode() -> bool:
    return _get_infra_mode() == "azure"


def _verify_admin_token(authorization: str | None) -> bool:
    """Lightweight tenant-ID check on a Bearer JWT for Azure mode.

    This is intentionally *not* a production-grade validation — it only
    decodes the JWT payload (without signature verification) and checks
    that the ``tid`` claim matches the configured tenant.  It exists as a
    simple guard for internal admin tooling.
    """

    if not authorization or not authorization.startswith("Bearer "):
        return False

    token = authorization.removeprefix("Bearer ").strip()
    try:
        # JWT is three base64url segments separated by dots.
        payload_segment = token.split(".")[1]
        # Add padding so base64 doesn't complain.
        padding = 4 - len(payload_segment) % 4
        if padding != 4:
            payload_segment += "=" * padding
        decoded = base64.urlsafe_b64decode(payload_segment)
        claims = json.loads(decoded)
    except Exception:
        return False

    expected_tid = _get_tenant_id()
    if not expected_tid:
        logger.warning("AZURE_TENANT_ID not set — rejecting admin request")
        return False

    return claims.get("tid") == expected_tid


def _require_auth(authorization: str | None) -> JSONResponse | None:
    """Return an error response when the request may not use the editor, else ``None``.

    Azure mode requires a tenant token, local modes are open, and any other ``INFRA`` value is refused so that a typo
    cannot expose the persistent emulator write path.
    """

    infra = _get_infra_mode()
    if infra in LOCAL_INFRA_MODES:
        return None

    if infra != AZURE_INFRA_MODE:
        return JSONResponse({"error": "Service infrastructure mode is not configured correctly."}, status_code=500)

    if not _verify_admin_token(authorization):
        return JSONResponse({"error": "Unauthorized"}, status_code=401)

    return None


def _load_azure_config_for_label(label: str) -> dict[str, str]:
    """Load config from Azure App Configuration for a specific label."""

    from azure.appconfiguration.provider import AzureAppConfigurationKeyVaultOptions, SettingSelector, load
    from azure.identity import DefaultAzureCredential

    client_id = os.getenv("AZURE_CLIENT_ID")
    credential = DefaultAzureCredential(managed_identity_client_id=client_id) if client_id else DefaultAzureCredential()

    endpoint = os.getenv("AZURE_APPCONFIG_ENDPOINT", "")
    config = load(
        endpoint=endpoint,
        credential=credential,
        selects=[SettingSelector(key_filter="*", label_filter=label)],
        key_vault_options=AzureAppConfigurationKeyVaultOptions(credential=credential),
    )

    return {k: str(v) for k, v in dict(config).items()}


def _set_azure_config_value(key: str, value: str, label: str) -> None:
    """Write a config value to Azure App Configuration for a specific label."""

    from azure.appconfiguration import AzureAppConfigurationClient, ConfigurationSetting
    from azure.identity import DefaultAzureCredential

    client_id = os.getenv("AZURE_CLIENT_ID")
    credential = DefaultAzureCredential(managed_identity_client_id=client_id) if client_id else DefaultAzureCredential()

    endpoint = os.getenv("AZURE_APPCONFIG_ENDPOINT", "")
    client = AzureAppConfigurationClient(base_url=endpoint, credential=credential)

    setting = ConfigurationSetting(key=key, value=value, label=label)
    client.set_configuration_setting(setting)
    logger.info("Persisted config key '%s' (label=%s) to Azure App Configuration", key, label)


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------


@router.get("/admin", response_class=HTMLResponse)
def admin_page() -> HTMLResponse:
    """Serve the single-page admin UI."""

    infra = _get_infra_mode()
    client_id = _get_client_id()
    tenant_id = _get_tenant_id()
    commit_sha = os.getenv("COMMIT_SHA", "unknown")

    html = _build_admin_html(infra=infra, client_id=client_id, tenant_id=tenant_id, commit_sha=commit_sha)
    return HTMLResponse(content=html)


@router.get("/admin/api/config")
def admin_get_config(
    authorization: str | None = Header(default=None),
    label: str | None = None,
) -> Response:
    """Return config keys and values as JSON.

    When ``label`` is provided and the service runs in Azure mode, loads
    config directly from Azure App Configuration for that label. Otherwise
    returns the in-memory snapshot.
    """

    auth_error = _require_auth(authorization)
    if auth_error is not None:
        return auth_error

    if label and _is_azure_mode():
        try:
            snapshot = _load_azure_config_for_label(label)
            return JSONResponse(snapshot)
        except Exception as exc:
            logger.warning("Failed to load config for label '%s': %s", label, exc)
            return JSONResponse({"error": f"Failed to load label '{label}': {exc}"}, status_code=500)

    snapshot = get_config()
    return JSONResponse(snapshot)


@router.get("/admin/api/meta")
def admin_get_meta(authorization: str | None = Header(default=None)) -> Response:
    """Return who is calling exp and which keys only reach a consumer on restart or rebuild.

    ``clients`` is this process's own registry, so with several exp replicas it shows only the replica that answered.
    ``buildTimeTargetsByKey`` names, per key, the targets that read it when they are built or started; every other
    consumer of the key picks an edit up live.
    """

    auth_error = _require_auth(authorization)
    if auth_error is not None:
        return auth_error

    return JSONResponse(
        {
            "clients": [
                {
                    "name": entry.name,
                    "version": entry.version,
                    "instance": entry.instance,
                    "firstSeenAt": entry.first_seen_at,
                    "lastSeenAt": entry.last_seen_at,
                    "requestCount": entry.request_count,
                    "lastTarget": entry.last_target,
                    "lastStage": entry.last_stage,
                }
                for entry in get_client_registry_snapshot()
            ],
            "clientsScope": "this exp process only",
            "buildTimeTargetsByKey": {key: list(targets) for key, targets in get_build_time_targets_by_key().items()},
        }
    )


@router.put("/admin/api/config/{key:path}")
async def admin_put_config(
    key: str,
    request: Request,
    authorization: str | None = Header(default=None),
) -> Response:
    """Update a single config value.

    When ``label`` is provided in the JSON body and the service runs in Azure
    mode, writes the value directly to Azure App Configuration for that label;
    Azure mode without a label is rejected. In local mode, writes to the App
    Configuration emulator's single label and refreshes the snapshot.
    """

    auth_error = _require_auth(authorization)
    if auth_error is not None:
        return auth_error

    try:
        body = await request.json()
    except Exception:
        return JSONResponse({"error": "Invalid JSON body"}, status_code=400)

    if not isinstance(body, dict):
        return JSONResponse({"error": "Invalid JSON body"}, status_code=400)

    if not key.strip() or any(ord(character) < 32 or ord(character) == 127 for character in key):
        return JSONResponse(
            {"error": "Invalid key: it must not be blank or contain control characters"}, status_code=400
        )

    value = body.get("value")
    if value is None:
        return JSONResponse({"error": "Missing 'value' field"}, status_code=400)

    text = scalar_to_text(value)
    if text is None:
        return JSONResponse({"error": "'value' must be a string, number, or boolean"}, status_code=400)

    label = body.get("label")

    # Write to Azure App Configuration when a label is specified
    if label and _is_azure_mode():
        try:
            _set_azure_config_value(key, text, label)
            return JSONResponse({"key": key, "value": text, "label": label, "persisted": True})
        except Exception as exc:
            logger.warning("Failed to set config key '%s' (label=%s): %s", key, label, exc)
            return JSONResponse({"error": f"Failed to persist: {exc}"}, status_code=500)

    if not _is_azure_mode():
        return await _put_emulator_value(key, text, label)

    return JSONResponse(
        {"error": "Azure configuration can only be edited by selecting a label"},
        status_code=400,
    )


async def _put_emulator_value(key: str, value: str, requested_label: object) -> Response:
    """Persist one edit to the local emulator without blocking the event loop.

    The emulator holds a single label, so an explicit label is accepted only when it names that label; anything
    else would be stored under a label no reader ever serves.
    """

    label = str(requested_label).strip().upper() if requested_label else LOCAL_LABEL
    if label != LOCAL_LABEL:
        return JSONResponse(
            {"error": f"The local emulator holds only label {LOCAL_LABEL}; cannot write label '{requested_label}'"},
            status_code=400,
        )

    try:
        key, existed = await run_in_threadpool(persist_emulator_value, key, value, label)
    except Exception:
        logger.exception("Failed to set config key '%s' (label=%s)", key, label)
        return JSONResponse({"error": "Failed to persist the value to the App Configuration emulator"}, status_code=500)

    refreshed = True
    try:
        await run_in_threadpool(refresh_config)
    except Exception:
        # The write is committed; the next scheduled refresh publishes it.
        logger.exception("Persisted config key '%s' (label=%s) but could not refresh the snapshot", key, label)
        refreshed = False

    return JSONResponse(
        {"key": key, "value": value, "label": label, "existed": existed, "persisted": True, "refreshed": refreshed},
        status_code=200 if existed else 201,
    )


# ---------------------------------------------------------------------------
# HTML builder
# ---------------------------------------------------------------------------


def _build_admin_html(*, infra: str, client_id: str, tenant_id: str, commit_sha: str) -> str:
    is_azure = infra == "azure"
    auth_label = "MSAL (Entra ID)" if is_azure else "None (open)"
    short_sha = commit_sha[:12] if len(commit_sha) >= 12 else commit_sha
    commit_url = f"https://github.com/arolariu/arolariu.ro/commit/{commit_sha}" if commit_sha != "unknown" else ""

    # Pre-build long HTML fragments to stay under line-length limit.
    sha_badge = (
        f'<a href="{commit_url}" target="_blank" rel="noopener" '
        f'style="text-decoration:none"><span class="badge badge-auth" '
        f'title="{commit_sha}">&#x1f517; {short_sha}</span></a>'
        if commit_url
        else f'<span class="badge badge-auth">{short_sha}</span>'
    )
    label_tabs = (
        "<div class='tab-group'>"
        "<span class='tab active' data-label='DEVELOPMENT' onclick='switchLabel(this)'>DEV</span>"
        "<span class='tab' data-label='PRODUCTION' onclick='switchLabel(this)'>PROD</span>"
        "</div>"
        if is_azure
        else ""
    )
    signin_btn = (
        "<button class='btn btn-signin' id='btn-signin' onclick='signIn()'>Sign In</button>" if is_azure else ""
    )

    return f"""\
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>exp admin</title>
<style>
*,*::before,*::after{{box-sizing:border-box}}
body{{
  margin:0;padding:0;
  font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Oxygen,sans-serif;
  background:#0d1117;color:#c9d1d9;
}}
.header{{
  background:#161b22;border-bottom:1px solid #30363d;
  padding:16px 24px;display:flex;align-items:center;gap:16px;flex-wrap:wrap;
}}
.header h1{{margin:0;font-size:18px;color:#58a6ff}}
.badge{{
  display:inline-block;padding:2px 8px;border-radius:12px;font-size:12px;
  font-weight:600;text-transform:uppercase;
}}
.badge-local{{background:#238636;color:#fff}}
.badge-azure{{background:#1f6feb;color:#fff}}
.badge-auth{{background:#30363d;color:#8b949e}}
.toolbar{{
  padding:12px 24px;display:flex;gap:8px;align-items:center;
  border-bottom:1px solid #21262d;background:#0d1117;
}}
.btn{{
  padding:6px 14px;border:1px solid #30363d;border-radius:6px;
  background:#21262d;color:#c9d1d9;cursor:pointer;font-size:13px;
  transition:background .15s;
}}
.btn:hover{{background:#30363d}}
.btn-primary{{background:#238636;border-color:#238636;color:#fff}}
.btn-primary:hover{{background:#2ea043}}
.btn-signin{{background:#1f6feb;border-color:#1f6feb;color:#fff}}
.btn-signin:hover{{background:#388bfd}}
#user-info{{font-size:13px;color:#8b949e;margin-left:auto}}

.container{{padding:16px 24px}}
table{{
  width:100%;border-collapse:collapse;
  font-size:13px;table-layout:fixed;
}}
th{{
  text-align:left;padding:8px 12px;
  background:#161b22;border-bottom:2px solid #30363d;
  color:#8b949e;font-weight:600;position:sticky;top:0;
}}
td{{
  padding:6px 12px;border-bottom:1px solid #21262d;
  vertical-align:middle;
}}
.col-key{{width:34%}}
.col-val{{width:38%}}
.col-apply{{width:16%}}
.col-act{{width:12%;text-align:right}}
.apply-cell{{font-size:12px;color:#8b949e}}
.apply-restart{{color:#d29922}}
.clients-panel{{padding:0 24px 24px}}
.clients-panel h2{{font-size:14px;color:#8b949e;margin:24px 0 4px}}
.clients-scope{{font-size:12px;color:#484f58;margin:0 0 8px}}
tr:hover td{{background:#161b22}}
.key-cell{{
  font-family:'Cascadia Code','Fira Code',Consolas,monospace;
  font-size:12px;color:#79c0ff;word-break:break-all;
}}
.val-input{{
  width:100%;padding:4px 8px;border:1px solid #30363d;border-radius:4px;
  background:#0d1117;color:#c9d1d9;
  font-family:'Cascadia Code','Fira Code',Consolas,monospace;
  font-size:12px;
}}
.val-input:focus{{border-color:#58a6ff;outline:none;box-shadow:0 0 0 2px rgba(88,166,255,.3)}}

/* Toggle switch for feature flags */
.toggle{{position:relative;display:inline-block;width:42px;height:22px}}
.toggle input{{opacity:0;width:0;height:0}}
.slider{{
  position:absolute;cursor:pointer;inset:0;
  background:#30363d;border-radius:22px;transition:.2s;
}}
.slider::before{{
  content:'';position:absolute;height:16px;width:16px;left:3px;bottom:3px;
  background:#c9d1d9;border-radius:50%;transition:.2s;
}}
input:checked+.slider{{background:#238636}}
input:checked+.slider::before{{transform:translateX(20px)}}

/* Flash feedback */
@keyframes flash-green{{0%{{background:#238636}}100%{{background:transparent}}}}
@keyframes flash-red{{0%{{background:#da3633}}100%{{background:transparent}}}}
.flash-ok{{animation:flash-green .6s ease-out}}
.flash-err{{animation:flash-red .6s ease-out}}

.empty{{text-align:center;padding:40px;color:#484f58}}
.search-box{{
  padding:6px 12px;border:1px solid #30363d;border-radius:6px;
  background:#0d1117;color:#c9d1d9;font-size:13px;width:260px;
}}
.search-box:focus{{border-color:#58a6ff;outline:none}}
.count{{font-size:12px;color:#484f58}}
.tab-group{{display:flex;gap:4px;margin-left:8px}}
.tab{{
  padding:4px 12px;border:1px solid #30363d;border-radius:6px;
  background:#21262d;color:#8b949e;cursor:pointer;font-size:12px;
  font-weight:600;text-transform:uppercase;transition:all .15s;
}}
.tab:hover{{background:#30363d;color:#c9d1d9}}
.tab.active{{background:#1f6feb;border-color:#1f6feb;color:#fff}}
</style>
</head>
<body>
<div class="header">
  <h1>exp.arolariu.ro — admin</h1>
  <span class="badge {"badge-azure" if is_azure else "badge-local"}">{infra}</span>
  <span class="badge badge-auth">auth: {auth_label}</span>
  {sha_badge}
</div>
<div class="toolbar">
  <button class="btn btn-primary" onclick="refreshConfig()" id="btn-refresh">&#x21bb; Refresh</button>
  {label_tabs}
  <input class="search-box" type="text" id="search" placeholder="Filter keys\u2026" oninput="filterRows()" />
  <span class="count" id="count"></span>
  {signin_btn}
  <span id="user-info"></span>
</div>
<div class="container">
  <table>
    <thead><tr>
      <th class="col-key">Key</th>
      <th class="col-val">Value</th>
      <th class="col-apply">Applies</th>
      <th class="col-act"></th>
    </tr></thead>
    <tbody id="config-body">
      <tr><td colspan="4" class="empty">Loading\u2026</td></tr>
    </tbody>
  </table>
</div>
<div class="clients-panel">
  <h2>Connected clients</h2>
  <p class="clients-scope" id="clients-scope"></p>
  <table>
    <thead><tr>
      <th>Client</th>
      <th>Version</th>
      <th>Instance</th>
      <th>Last target</th>
      <th>Last stage</th>
      <th>Requests</th>
      <th>Last seen</th>
    </tr></thead>
    <tbody id="clients-body">
      <tr><td colspan="7" class="empty">No clients have called this exp process yet.</td></tr>
    </tbody>
  </table>
</div>

{"<script src='https://alcdn.msauth.net/browser/2.38.0/js/msal-browser.min.js'></script>" if is_azure else ""}
<script>
(function() {{
  "use strict";

  const INFRA = "{infra}";
  const IS_AZURE = INFRA === "azure";
  const CLIENT_ID = "{client_id}";
  const TENANT_ID = "{tenant_id}";
  const AUTHORITY = "https://login.microsoftonline.com/" + TENANT_ID;

  let accessToken = null;
  let msalInstance = null;
  let currentLabel = IS_AZURE ? "DEVELOPMENT" : "";

  // Feature-flag key detection
  function isFeatureFlag(key) {{
    return key.startsWith("FeatureManagement:") || key.startsWith(".appconfig.featureflag/");
  }}

  function featureFlagEnabled(value) {{
    if (!value) return false;
    const lower = value.trim().toLowerCase();
    if (lower === "true" || lower === "1" || lower === "yes") return true;
    if (lower === "false" || lower === "0" || lower === "no") return false;
    // Try JSON payload (Azure App Configuration format)
    try {{
      const obj = JSON.parse(value);
      return Boolean(obj.enabled);
    }} catch (_) {{
      return false;
    }}
  }}

  // ---- MSAL ----
  if (IS_AZURE && typeof msal !== "undefined" && CLIENT_ID && TENANT_ID) {{
    msalInstance = new msal.PublicClientApplication({{
      auth: {{ clientId: CLIENT_ID, authority: AUTHORITY, redirectUri: window.location.origin + "/admin" }},
      cache: {{ cacheLocation: "sessionStorage" }},
    }});
    // MSAL 2.x requires initialize() before any interaction
    msalInstance.initialize().then(() => {{
      console.log("MSAL initialized");
    }}).catch(e => {{
      console.error("MSAL init failed", e);
      msalInstance = null;
    }});
  }}

  window.signIn = async function() {{
    if (!msalInstance) return;
    try {{
      const resp = await msalInstance.loginPopup({{ scopes: ["openid", "profile", "email"] }});
      accessToken = resp.accessToken || resp.idToken;
      document.getElementById("user-info").textContent = resp.account?.username || "signed in";
      document.getElementById("btn-signin").style.display = "none";
      refreshConfig();
    }} catch (e) {{
      console.error("MSAL sign-in failed", e);
    }}
  }};

  function authHeaders() {{
    const h = {{"Content-Type": "application/json"}};
    if (IS_AZURE && accessToken) h["Authorization"] = "Bearer " + accessToken;
    return h;
  }}

  // ---- Config table ----
  let allEntries = [];
  let buildTimeTargetsByKey = {{}};

  function appliesCell(key) {{
    const targets = buildTimeTargetsByKey[key];
    if (!targets || targets.length === 0) return '<td class="apply-cell">live</td>';
    return '<td class="apply-cell apply-restart">restart/rebuild: ' + escHtml(targets.join(",")) + '</td>';
  }}

  function renderTable(entries) {{
    const tbody = document.getElementById("config-body");
    if (entries.length === 0) {{
      tbody.innerHTML = '<tr><td colspan="4" class="empty">No keys found.</td></tr>';
      document.getElementById("count").textContent = "";
      return;
    }}
    document.getElementById("count").textContent = entries.length + " keys";
    tbody.innerHTML = entries.map(([k, v]) => {{
      const flag = isFeatureFlag(k);
      const checked = flag && featureFlagEnabled(v);
      const id = "row-" + CSS.escape(k);
      if (flag) {{
        return `<tr id="${{id}}">
          <td class="key-cell">${{escHtml(k)}}</td>
          <td>
            <label class="toggle">
              <input type="checkbox" ${{checked ? "checked" : ""}}
                     onchange="saveFlag('${{escAttr(k)}}', this.checked, this.closest('tr'))" />
              <span class="slider"></span>
            </label>
          </td>
          ${{appliesCell(k)}}
          <td></td>
        </tr>`;
      }}
      return `<tr id="${{id}}">
        <td class="key-cell">${{escHtml(k)}}</td>
        <td><input class="val-input" value="${{escAttr(v)}}" data-key="${{escAttr(k)}}" /></td>
        ${{appliesCell(k)}}
        <td style="text-align:right">
          <button class="btn" onclick="saveRow(this.closest('tr'))">Save</button>
        </td>
      </tr>`;
    }}).join("");
  }}

  function renderClients(meta) {{
    const tbody = document.getElementById("clients-body");
    document.getElementById("clients-scope").textContent =
      "Self-asserted, attribution only; " + meta.clientsScope + ".";
    if (meta.clients.length === 0) {{
      tbody.innerHTML = '<tr><td colspan="7" class="empty">No clients have called this exp process yet.</td></tr>';
      return;
    }}
    tbody.innerHTML = meta.clients.map(c => `<tr>
      <td class="key-cell">${{escHtml(c.name)}}</td>
      <td>${{escHtml(c.version)}}</td>
      <td>${{escHtml(c.instance)}}</td>
      <td>${{escHtml(c.lastTarget)}}</td>
      <td>${{escHtml(c.lastStage)}}</td>
      <td>${{c.requestCount}}</td>
      <td>${{escHtml(c.lastSeenAt)}}</td>
    </tr>`).join("");
  }}

  async function loadMeta() {{
    try {{
      const resp = await fetch("/admin/api/meta", {{headers: authHeaders()}});
      if (!resp.ok) throw new Error(resp.status);
      const meta = await resp.json();
      buildTimeTargetsByKey = meta.buildTimeTargetsByKey || {{}};
      renderClients(meta);
      filterRows();
    }} catch (e) {{
      console.error("Failed to load meta", e);
    }}
  }}

  function escHtml(s) {{
    return s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
  }}
  function escAttr(s) {{
    return s.replace(/&/g,"&amp;").replace(/"/g,"&quot;")
      .replace(/'/g,"&#39;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
  }}

  function flash(el, ok) {{
    el.classList.remove("flash-ok","flash-err");
    // Force reflow to restart animation.
    void el.offsetWidth;
    el.classList.add(ok ? "flash-ok" : "flash-err");
  }}

  window.switchLabel = function(el) {{
    currentLabel = el.dataset.label;
    document.querySelectorAll(".tab").forEach(t => t.classList.remove("active"));
    el.classList.add("active");
    refreshConfig();
  }};

  window.refreshConfig = async function() {{
    try {{
      const labelParam = currentLabel ? "?label=" + encodeURIComponent(currentLabel) : "";
      const resp = await fetch("/admin/api/config" + labelParam, {{headers: authHeaders()}});
      if (!resp.ok) throw new Error(resp.status);
      const data = await resp.json();
      allEntries = Object.entries(data).sort(([a],[b]) => a.localeCompare(b));
      filterRows();
      loadMeta();
    }} catch (e) {{
      console.error("Failed to load config", e);
      document.getElementById("config-body").innerHTML =
        '<tr><td colspan="4" class="empty" style="color:#da3633">Failed to load config. ' +
        (IS_AZURE ? "Sign in first." : "Check service.") + '</td></tr>';
    }}
  }};

  window.filterRows = function() {{
    const q = (document.getElementById("search").value || "").toLowerCase();
    const filtered = q ? allEntries.filter(([k]) => k.toLowerCase().includes(q)) : allEntries;
    renderTable(filtered);
  }};

  // A committed edit whose snapshot refresh failed is reported by the server as refreshed=false.
  async function savedAndVisible(resp) {{
    if (!resp.ok) return false;
    try {{
      return (await resp.json()).refreshed !== false;
    }} catch (_) {{
      return true;
    }}
  }}

  window.saveRow = async function(tr) {{
    const input = tr.querySelector(".val-input");
    const key = input.dataset.key;
    const value = input.value;
    try {{
      const payload = currentLabel ? {{value, label: currentLabel}} : {{value}};
      const resp = await fetch("/admin/api/config/" + encodeURIComponent(key), {{
        method: "PUT",
        headers: authHeaders(),
        body: JSON.stringify(payload),
      }});
      const saved = await savedAndVisible(resp);
      flash(tr, saved);
      if (saved) {{
        const idx = allEntries.findIndex(([k]) => k === key);
        if (idx >= 0) allEntries[idx][1] = value;
      }}
    }} catch (_) {{
      flash(tr, false);
    }}
  }};

  window.saveFlag = async function(key, enabled, tr) {{
    const value = enabled ? "true" : "false";
    try {{
      const payload = currentLabel ? {{value, label: currentLabel}} : {{value}};
      const resp = await fetch("/admin/api/config/" + encodeURIComponent(key), {{
        method: "PUT",
        headers: authHeaders(),
        body: JSON.stringify(payload),
      }});
      const saved = await savedAndVisible(resp);
      flash(tr, saved);
      if (saved) {{
        const idx = allEntries.findIndex(([k]) => k === key);
        if (idx >= 0) allEntries[idx][1] = value;
      }}
    }} catch (_) {{
      flash(tr, false);
    }}
  }};

  // Auto-load on page ready
  refreshConfig();
}})();
</script>
</body>
</html>"""
