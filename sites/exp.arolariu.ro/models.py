"""Typed request and response contracts exposed by exp.arolariu.ro.

The service intentionally models API and website payloads separately so each
consumer receives a documented contract that matches its own build-time and
run-time needs. The `/api/v1/config` endpoint uses a dedicated single-config
response model because it serves one indexed value at a time instead of an
entire target document.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class ExpModel(BaseModel):
    """Base model configuration shared across immutable exp payload contracts."""

    model_config = ConfigDict(
        extra="forbid",
        frozen=True,
        populate_by_name=True,
        serialize_by_alias=True,
    )


class ErrorResponse(ExpModel):
    """Represents a standardized error payload returned by exp endpoints."""

    error: str = Field(description="Human-readable error message.")
    deniedKeys: list[str] | None = Field(default=None, description="Reserved denied-key metadata.")
    invalidKeys: list[str] | None = Field(default=None, description="Reserved invalid-key metadata.")
    missingRequiredKeys: list[str] | None = Field(
        default=None,
        description="Required configuration keys that could not be resolved.",
    )


class ConnectedClient(ExpModel):
    """Represents one self-identified client that called exp since this process started."""

    name: str = Field(description="Self-asserted client name from X-Exp-Client, or unknown.")
    version: str = Field(description="Self-asserted client build or version label from X-Exp-Version.")
    instance: str = Field(description="Self-asserted client instance label from X-Exp-Instance.")
    firstSeenAt: str = Field(description="UTC timestamp of the first request from this client.")
    lastSeenAt: str = Field(description="UTC timestamp of the most recent request from this client.")
    requestCount: int = Field(description="Number of config requests observed from this client.")
    lastTarget: str = Field(description="Target named by the client's most recent request.")
    lastStage: str = Field(description="Stage (build-time, run-time, or config) of the client's most recent request.")


class HealthResponse(ExpModel):
    """Represents a liveness response payload enriched with process diagnostics."""

    status: str = Field(description="Health classification for the current probe.")
    environment: str = Field(description="Infrastructure mode resolved from INFRA.")
    timestamp: str = Field(description="UTC timestamp for when the probe result was generated.")
    startedAt: str = Field(description="UTC timestamp for when the current microservice process started.")
    uptimeSeconds: float = Field(description="Observed process uptime in seconds for the current worker.")
    hostname: str = Field(description="Hostname of the container or machine serving the request.")
    processId: int = Field(description="Operating-system process identifier of the current worker.")
    requestsServed: int = Field(description="Number of HTTP requests observed by the current process lifetime.")
    requestsByPath: dict[str, int] = Field(
        default_factory=dict,
        description="Count of observed HTTP requests grouped by request path.",
    )
    configKeysLoaded: int = Field(description="Number of configuration keys currently held in the in-memory snapshot.")
    configLoadCount: int = Field(description="Number of times the in-memory configuration snapshot has been loaded.")
    lastConfigLoadedAt: str | None = Field(
        default=None,
        description="UTC timestamp for the last successful configuration snapshot load.",
    )
    configResponsesServed: int = Field(
        description="Number of successful build-time, run-time, or single-key config responses served by this process.",
    )
    configValuesServed: int = Field(
        description="Total number of configuration values returned across all successful config-serving responses.",
    )
    configResponsesByEndpoint: dict[str, int] = Field(
        default_factory=dict,
        description="Successful configuration responses grouped by endpoint category.",
    )
    configResponsesByTarget: dict[str, int] = Field(
        default_factory=dict,
        description="Successful configuration responses grouped by resolved consumer target.",
    )
    configResponsesByCaller: dict[str, int] = Field(
        default_factory=dict,
        description="Successful configuration responses grouped by caller identity or local consumer label.",
    )
    configResponsesByClient: dict[str, int] = Field(
        default_factory=dict,
        description="Successful configuration responses grouped by self-asserted client name (attribution only).",
    )
    connectedClients: list[ConnectedClient] = Field(
        default_factory=list,
        description="Self-identified clients seen by this exp process, most recently seen first. Attribution only.",
    )
    configValuesByTarget: dict[str, int] = Field(
        default_factory=dict,
        description="Returned configuration value counts grouped by resolved consumer target.",
    )
    configValuesByCaller: dict[str, int] = Field(
        default_factory=dict,
        description="Returned configuration value counts grouped by caller identity or local consumer label.",
    )
    configValuesByName: dict[str, int] = Field(
        default_factory=dict,
        description="Returned configuration value counts grouped by configuration key name.",
    )
    lastConfigServedAt: str | None = Field(
        default=None,
        description="UTC timestamp for the most recent successful config-serving response.",
    )


class ReadyResponse(HealthResponse):
    """Represents a readiness response payload."""

    keysLoaded: int = Field(default=0, description="Number of configuration keys currently loaded.")


class ApiBuildTimeConfig(ExpModel):
    """Configuration values the API reads once, when it starts.

    The observability exporters are wired at startup, so an edit to this value reaches a running API only after a
    restart. Every other API value is run-time; see ``ApiRunTimeConfig``.
    """

    application_insights_endpoint: str = Field(
        alias="Endpoints:Observability:Telemetry",
        description="Telemetry endpoint under the Endpoint hierarchy, used by observability exporters.",
    )


class ApiRunTimeConfig(ExpModel):
    """Configuration values the API swaps in a running process, with no restart.

    Every field in this model is server-only. The API uses these values to wire
    authentication, dependency endpoints, and data-store connectivity.
    """

    jwt_secret: str = Field(
        alias="Auth:JWT:Secret",
        description="HS256 signing secret used by the API authentication flow. Never expose or log this value.",
    )
    jwt_issuer: str = Field(
        alias="Auth:JWT:Issuer",
        description="JWT issuer URI used when the API validates and issues tokens.",
    )
    jwt_audience: str = Field(
        alias="Auth:JWT:Audience",
        description="JWT audience identifier expected by the API authentication pipeline.",
    )
    azure_tenant_id: str = Field(
        alias="Identity:Tenant:Id",
        description="Identity tenant identifier used by cloud-dependent API integrations.",
    )
    sql_server_connection_string: str = Field(
        alias="Endpoints:Database:SQL",
        description=(
            "SQL database endpoint under the Endpoint hierarchy, "
            "used by the API authentication and relational data flows."
        ),
    )
    no_sql_server_connection_string: str = Field(
        alias="Endpoints:Database:NoSQL",
        description="NoSQL database endpoint under the Endpoint hierarchy, used by invoice document storage flows.",
    )
    storage_account_endpoint: str = Field(
        alias="Endpoints:Storage:Blob",
        description=(
            "Blob storage endpoint under the Endpoint hierarchy, "
            "used for invoice scans and other persisted binary assets."
        ),
    )
    cognitive_services_endpoint: str = Field(
        alias="Endpoints:AI:OCR",
        description=(
            "OCR endpoint under the Endpoint hierarchy, used by document analysis and related enrichment flows."
        ),
    )
    cognitive_services_key: str = Field(
        alias="Endpoints:AI:OCR:Key",
        description=(
            "Credential under the Endpoint hierarchy, used by the API when an OCR integration still requires a key."
        ),
    )


class WebsiteBuildTimeConfig(ExpModel):
    """Configuration values needed to build the website and boot its server runtime.

    Only values that are safe to hand to the compiler belong here: server-side
    infrastructure config and the public build inputs (Site:*, the Clerk
    publishable key) that the launcher passes to the build as environment
    variables or build arguments. Private values such as the Clerk secret key
    are delivered only by the run-time document.
    """

    clerk_publishable_key: str = Field(
        alias="Auth:Clerk:PublishableKey",
        description="Clerk publishable key inlined into the Next.js client bundle at build time.",
    )
    jwt_issuer: str = Field(
        alias="Auth:JWT:Issuer",
        description="Issuer value used when the website validates BFF-authored JWTs.",
    )
    jwt_audience: str = Field(
        alias="Auth:JWT:Audience",
        description="Audience value used for server-side JWT validation and issuance flows.",
    )
    api_endpoint: str = Field(
        alias="Endpoints:Service:Api",
        description=(
            "Base URL of the API service under the Endpoint hierarchy, called by the website from server-side code."
        ),
    )
    storage_account_endpoint: str = Field(
        alias="Endpoints:Storage:Blob",
        description=(
            "Blob storage endpoint under the Endpoint hierarchy, "
            "used by server-side upload helpers and storage clients."
        ),
    )
    site_environment: str = Field(
        alias="Site:Environment",
        description="Deployment environment label (Development or Production).",
    )
    site_name: str = Field(
        alias="Site:Name",
        description="Canonical site domain name (e.g. arolariu.ro).",
    )
    site_url: str = Field(
        alias="Site:Url",
        description="Fully-qualified site URL (e.g. https://arolariu.ro).",
    )


class WebsiteRunTimeConfig(WebsiteBuildTimeConfig):
    """Configuration values used by the website during server-side request execution.

    Run-time website config extends the build-time document with server-only
    secrets such as the Clerk secret key, the JWT signing secret and optional
    communication-provider credentials.
    """

    clerk_secret_key: str = Field(
        alias="Auth:Clerk:SecretKey",
        description="Clerk secret key for server-side authentication. Never forward this value to the browser.",
    )
    jwt_secret: str = Field(
        alias="Auth:JWT:Secret",
        description=(
            "HS256 signing secret used by the website's server-side auth bridge. "
            "Never forward this value to the browser."
        ),
    )
    resend_api_key: str = Field(
        alias="Communication:Email:ApiKey",
        description=(
            "Optional email API key used by server-side email flows. Empty string means email is not configured."
        ),
    )


class BaseConfigDocumentResponse(ExpModel):
    """Shared envelope for target-scoped build-time and run-time config documents."""

    contractVersion: str = Field(default="1", description="Contract version for the response payload.")
    version: str = Field(description="Deterministic hash of the served document definition.")
    refreshIntervalSeconds: int = Field(
        default=300,
        description="Recommended refresh cadence for the caller snapshot cache.",
    )
    fetchedAt: str = Field(description="UTC timestamp for when the document was created.")


class ApiBuildTimeConfigDocumentResponse(BaseConfigDocumentResponse):
    """Build-time payload returned by ``GET /api/v1/build-time?for=api``."""

    target: Literal["api"] = Field(default="api", description="Target identifier for the API caller.")
    config: ApiBuildTimeConfig = Field(description="Build-time configuration values owned by the API contract.")


class WebsiteBuildTimeConfigDocumentResponse(BaseConfigDocumentResponse):
    """Build-time payload returned by ``GET /api/v1/build-time?for=website``."""

    target: Literal["website"] = Field(default="website", description="Target identifier for the website caller.")
    config: WebsiteBuildTimeConfig = Field(
        description="Build-time configuration values owned by the website contract.",
    )


class ApiRunTimeConfigDocumentResponse(BaseConfigDocumentResponse):
    """Run-time payload returned by ``GET /api/v1/run-time?for=api``."""

    target: Literal["api"] = Field(default="api", description="Target identifier for the API caller.")
    config: ApiRunTimeConfig = Field(description="Run-time configuration values owned by the API contract.")
    features: dict[str, bool] = Field(
        default_factory=dict,
        description="Feature-flag states available to the API caller. The API currently exposes none by default.",
    )


class WebsiteRunTimeConfigDocumentResponse(BaseConfigDocumentResponse):
    """Run-time payload returned by ``GET /api/v1/run-time?for=website``."""

    target: Literal["website"] = Field(default="website", description="Target identifier for the website caller.")
    config: WebsiteRunTimeConfig = Field(
        description="Run-time configuration values owned by the website contract.",
    )
    features: dict[str, bool] = Field(
        default_factory=dict,
        description="Website feature-flag states, such as Commander and Web Vitals toggles.",
    )


class ConfigValueResponse(ExpModel):
    """Single indexed configuration value returned by ``GET /api/v1/config?name=...``.

    This response surfaces one configuration entry at a time together with the
    server-authored documentation that explains where the value is used and
    which callers are allowed to request it.
    """

    name: str = Field(description="Canonical configuration key name, for example ``Endpoints:Service:Api``.")
    value: str = Field(description="Resolved configuration value for the requested key.")
    availableForTargets: tuple[str, ...] = Field(
        description="Targets allowed to request this configuration key through the config endpoint.",
    )
    availableInDocuments: tuple[str, ...] = Field(
        description="Document identifiers that include this key, such as ``website.run-time``.",
    )
    requiredInDocuments: tuple[str, ...] = Field(
        description="Document identifiers where this key is required instead of optional.",
    )
    description: str = Field(description="Short explanation of what the config value represents.")
    usage: str = Field(description="Operational guidance describing how callers should use the config value.")
    refreshIntervalSeconds: int = Field(
        default=300,
        description="Recommended refresh cadence for re-reading this configuration entry.",
    )
    fetchedAt: str = Field(description="UTC timestamp for when the configuration value was resolved.")
