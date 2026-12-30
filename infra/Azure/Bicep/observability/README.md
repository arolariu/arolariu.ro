# Observability

This module creates a Log Analytics workspace and an Application Insights resource that stores its data there. The website, the API and exp
send their telemetry with OpenTelemetry. [RFC 1001](../../../../docs/rfc/1001-opentelemetry-observability-system.md) and
[RFC 2002](../../../../docs/rfc/2002-opentelemetry-backend-observability.md) describe the application side.

## Read the data with care

- Application Insights keeps 30% of the telemetry. It samples when the data arrives, not in the applications.
- The workspace accepts at most 3 GB per day, so data can be missing on a busy day.
- The workspace keeps data for 30 days. Application Insights is set to 90 days.
- The dev site gets no connection string from Bicep, so it does not send telemetry to Azure.

## Connection string

The website and exp read `APPLICATIONINSIGHTS_CONNECTION_STRING` from their app settings. The API ignores that setting. It uses
`Endpoints:Observability:Telemetry` from App Configuration, which you [fill in by hand](../configuration/README.md#values-to-fill-in).

## Not created by Bicep

- **Resource logs**: Add a diagnostic setting if you need logs from App Service, Front Door, Key Vault or a database. It is a new resource
  with its own ingestion cost.
- **Alerts and workbooks**: Create them in Azure Monitor.
- **Dashboards**: Use Azure Monitor dashboards with Grafana in the Azure portal. There is no separate Grafana resource.
