# Network

This module creates Azure Front Door, its WAF policy and the `arolariu.ro` DNS zone. Front Door serves only the main website. DNS sends
every other site straight to its host.

## Front Door

- The origin group has one origin. If the website fails its health probe, there is no second origin to take over.
- The cache key includes the query string. Next.js serves every optimized image from `/_next/image` and names the image in the query string,
  so a key without it would return the same image for all of them.
- The Standard SKU supports only custom WAF rules. Managed rule sets need Premium, which is a cost decision and a security decision. Add
  custom rules to `productionWAF` in `azureFrontDoor.bicep`.
- The website sends the HSTS header from `next.config.ts`. Front Door does not add one.

## DNS

| Records                                                            | Purpose                                   | Created by                               |
| ------------------------------------------------------------------ | ----------------------------------------- | ---------------------------------------- |
| `@` (alias A), `www` (CNAME), `_dnsauth`, `_dnsauth.www` (TXT)     | Front Door routing and domain validation  | `dnsZone.bicep`                          |
| `clerk`, `accounts` (CNAME)                                        | Clerk sign-in                             | `dnsZone.bicep`                          |
| `clkmail`, `clk._domainkey`, `clk2._domainkey` (CNAME)             | Clerk mail                                | `dnsZone.bicep`, with placeholder values |
| `send.mail` (MX), `resend._domainkey.mail` (TXT)                   | Resend mail routing and DKIM              | `dnsZone.bicep`, with placeholder values |
| `send.mail`, `_dmarc` (TXT)                                        | SPF and DMARC                             | `dnsZone.bicep`                          |
| `api`, `dev`, `docs`, `cv` (CNAME), `asuid.api`, `asuid.dev` (TXT) | Site hostnames and App Service validation | `bindings`                               |
| `exp` (CNAME), `asuid.exp` (TXT)                                   | exp hostname                              | [By hand](../sites/README.md#hostnames)  |

Three steps are manual:

1. Before you deploy, replace the `<your-…>` placeholders in `dnsZone.bicep` with the values from the Clerk and Resend dashboards. A
   deployment writes whatever the file contains.
2. At the registrar, delegate `arolariu.ro` to the name servers of the zone:

   ```bash
   az network dns zone show --resource-group arolariu-rg --name arolariu.ro --query nameServers
   ```

3. At the registrar, add the DS record that the zone's DNSSEC page shows in the Azure portal. Bicep signs the zone, but DNSSEC works only
   once the parent zone has this record.

## Purge the cache

Do this after you change a `Cache-Control` header or the caching settings of the route. The new setting does not remove responses that are
already cached at the edge. A purge changes production, so get approval first.

1. Check that the change is live. A HEAD request always goes to the origin, so it shows the header that the website sends now. It says
   nothing about the cache.

   ```bash
   curl --head https://arolariu.ro/api/user/
   ```

2. Find the domains of the route. Purge the custom domains and also the endpoint's own hostname, because the route serves both.

   ```bash
   az afd endpoint show \
     --resource-group arolariu-rg \
     --profile-name "<prefix>-afd" \
     --endpoint-name production \
     --query hostName --output tsv
   ```

3. Purge the paths on every domain. A purge ignores case and query strings, so one path clears all its variants. Purging `/images/*` does
   not clear the optimized images under `/_next/image`.

   ```bash
   az afd endpoint purge \
     --resource-group arolariu-rg \
     --profile-name "<prefix>-afd" \
     --endpoint-name production \
     --domains arolariu.ro www.arolariu.ro "<endpoint-hostname>" \
     --content-paths "/api/*" "/_next/image" "/_next/image/" "/images/*"
   ```

4. Wait up to ten minutes. Then request each path twice on each domain and look at the headers. Discard the body, because `/api/user`
   returns identity data.

   ```bash
   curl --silent --output /dev/null --dump-header - https://arolariu.ro/api/user/ | grep -iE "^(HTTP|cache-control|x-cache)"
   ```

`/api/user/` and `/api/health/` must answer with `cache-control: no-store` both times. Their `x-cache` header must be `TCP_MISS`,
`CONFIG_NOCACHE` or `PRIVATE_NOSTORE`. `TCP_HIT` or `TCP_REMOTE_HIT` means that an old response is still cached. A URL without the trailing
slash answers 308.

If the check fails, look at the website and the route first. Do not purge again until the website sends the right header.
