# RFC 1001: OpenTelemetry Observability System for Next.js 16

- **Status**: Implemented
- **Date**: 2025-10-11
- **Authors**: arolariu
- **Related Components**: `sites/arolariu.ro`, `src/instrumentation.server.ts`, `src/instrumentation.ts`,
  `src/lib/telemetry/healthPolicy.ts`
- **Related RFCs**: [RFC 2002](./2002-opentelemetry-backend-observability.md) (backend telemetry and end-to-end traces)

---

## Abstract

This RFC documents the implementation of a comprehensive observability system for the arolariu.ro Next.js 16 application using the
OpenTelemetry JavaScript packages declared in `sites/arolariu.ro/package.json` and pinned in the root `package.json`. The system provides
distributed tracing, metrics collection, and structured logging with a typed API that rejects span and metric names without an approved
prefix at compile time and supplies typed helpers for common attribute sets.

---

## 1. Motivation

### 1.1 Problem Statement

Modern Next.js applications operating in SSR-first, CSR-second, and Backend-for-Frontend (BFF) architectures require deep observability to:

1. **Trace Request Flows**: Track requests across server components, API routes, client components, and edge functions
2. **Monitor Performance**: Collect metrics for response times, database queries, cache operations, and business logic
3. **Debug Production Issues**: Correlate logs with traces to understand system behavior in production
4. **Prevent Instrumentation Errors**: Avoid high-cardinality attributes, typos in span names, and inconsistent semantic conventions

### 1.2 Design Goals

- **Type Safety**: Compile-time checks on span and metric name prefixes, plus typed attribute helpers
- **Architecture Alignment**: Distinguish between SSR, CSR, Edge, and API contexts
- **Low Runtime Overhead**: Batched trace and log export, periodic metric export
- **Developer Experience**: IntelliSense-driven API with helper functions
- **Standards Compliance**: Adhere to OpenTelemetry specification and semantic conventions

---

## 2. Technical Design

### 2.1 Architecture Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                      Next.js Application                        │
├─────────────────────────────────────────────────────────────────┤
│  instrumentation.ts                                             │
│  ├─ register() function                                         │
│  └─ Dynamic import of telemetry based on runtime                │
├─────────────────────────────────────────────────────────────────┤
│  instrumentation.server.ts                                      │
│  ├─ NodeSDK Configuration                                       │
│  │  ├─ Auto-instrumentations (HTTP, undici/fetch, DNS, etc.)    │
│  │  │  └─ FS disabled; health-probe requests ignored            │
│  │  ├─ createExporters(): Azure Monitor / OTLP HTTP / none      │
│  │  ├─ Traces: BatchSpanProcessor                               │
│  │  ├─ Metrics: PeriodicExportingMetricReader (60 s)            │
│  │  └─ Logs: LoggerProvider (BatchLogRecordProcessor)           │
│  ├─ Type System                                                 │
│  │  ├─ LogLevel, RenderContext, HttpMethod                      │
│  │  ├─ SpanOperationType, MetricName (template literals)        │
│  │  └─ Semantic Attribute Interfaces (6 types)                  │
│  ├─ API Functions                                               │
│  │  ├─ startTelemetry(), stopTelemetry()                        │
│  │  ├─ withSpan(), addSpanEvent(), setSpanAttributes()          │
│  │  ├─ recordSpanError()                                        │
│  │  ├─ createCounter(), createHistogram(), createUpDownCounter()│
│  │  ├─ getTracer(), getMeter()                                  │
│  │  ├─ injectTraceContextHeaders(), getTraceparentHeader()      │
│  │  └─ logWithTrace()                                           │
│  └─ Semantic Helpers                                            │
│     ├─ createHttpServerAttributes()                             │
│     ├─ createHttpClientAttributes()                             │
│     ├─ createNextJsAttributes()                                 │
│     ├─ createDatabaseAttributes()                               │
│     ├─ createCacheAttributes()                                  │
│     ├─ createAuthAttributes()                                   │
│     └─ createErrorAttributes()                                  │
├─────────────────────────────────────────────────────────────────┤
│  Application Code (API Routes, Server Actions, server utils)    │
│  └─ Uses telemetry API with type-safe helpers                   │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
Azure Monitor exporters (prod) / OTLP HTTP exporters (local)
                              │
                              ▼
      ┌───────────────────────────────────────────────┐
      │  Observability Backend                        │
      │  (Azure Application Insights in production;   │
      │   any OTLP-compatible backend locally)        │
      └───────────────────────────────────────────────┘
```

### 2.2 Core Components

#### 2.2.1 SDK Configuration

```typescript
// sites/arolariu.ro/src/instrumentation.server.ts (condensed)
function createExporters() {
  if (connectionString /* APPLICATIONINSIGHTS_CONNECTION_STRING */) {
    const credential = new DefaultAzureCredential({managedIdentityClientId: process.env["AZURE_CLIENT_ID"]});
    return {
      logExporter: new AzureMonitorLogExporter({connectionString, credential}),
      traceExporter: new AzureMonitorTraceExporter({connectionString, credential}),
      metricExporter: new AzureMonitorMetricExporter({connectionString, credential}),
    };
  }

  if (otlpEndpoint /* OTEL_EXPORTER_OTLP_ENDPOINT (no default) */) {
    return {
      logExporter: new OTLPLogExporter({url: `${otlpEndpoint}/v1/logs`, headers: {}}),
      traceExporter: new OTLPTraceExporter({url: `${otlpEndpoint}/v1/traces`, headers: {}}),
      metricExporter: new OTLPMetricExporter({url: `${otlpEndpoint}/v1/metrics`, headers: {}}),
    };
  }

  // Instrumentation and propagation stay active; logs go to the console only.
  return {logExporter: null, traceExporter: undefined, metricExporter: undefined};
}

const {traceExporter, metricExporter, logExporter} = createExporters();

let websiteLoggerProvider: LoggerProvider | null = null;
if (logExporter !== null) {
  websiteLoggerProvider = new LoggerProvider({
    ...(serviceResource ? {resource: serviceResource} : {}),
    processors: [new BatchLogRecordProcessor({exporter: logExporter})],
  });
}

const sdk = new NodeSDK({
  ...(serviceResource ? {resource: serviceResource} : {serviceName: "arolariu-website"}),
  ...(traceExporter ? {traceExporter} : {}),
  ...(metricExporter ? {metricReaders: [new PeriodicExportingMetricReader({exporter: metricExporter, exportIntervalMillis: 60_000})]} : {}),
  ...(traceExporter ? {spanProcessors: [new BatchSpanProcessor(traceExporter)]} : {}),
  instrumentations: [
    getNodeAutoInstrumentations({
      "@opentelemetry/instrumentation-fs": {enabled: false},
      "@opentelemetry/instrumentation-http": {ignoreIncomingRequestHook: (request) => shouldSuppressTelemetry(request.url)},
      "@opentelemetry/instrumentation-undici": {ignoreRequestHook: (request) => shouldSuppressTelemetry(request.path)},
    }),
  ],
});
```

**Design Decisions**:

- **One Module**: `src/instrumentation.server.ts` holds the configuration and the helpers, and no other module under `src/` imports an
  `@opentelemetry/*` package. It is exempt from the maximum file length, because splitting it would separate closely related code. It
  imports `server-only`, so a Client Component cannot use it.
- **Exporter Selection**: Azure Monitor exporters when `APPLICATIONINSIGHTS_CONNECTION_STRING` is set (production); OTLP HTTP exporters when
  `OTEL_EXPORTER_OTLP_ENDPOINT` is set (local collector); otherwise `createExporters()` returns no exporters (instrumentation and
  propagation stay active). The code applies no default OTLP endpoint, to avoid connection storms from auto-instrumented export requests to
  an unreachable collector. Because the SDK then receives no trace exporter or metric reader, it applies its own environment defaults (see
  §6.1).
- **Batch Span Processor**: Reduces network overhead by batching trace exports
- **Periodic Metric Reader**: Exports metrics every 60 seconds
- **Log Pipeline**: `LoggerProvider` + `BatchLogRecordProcessor`, created only when a log exporter exists
- **Auto-Instrumentation**: Node.js auto-instrumentations (HTTP, undici/`fetch`, DNS, …); file-system instrumentation is disabled;
  health-probe requests are ignored (`src/lib/telemetry/healthPolicy.ts`)
- **Package Versions**: The website manifest declares each package as `*`; the root `package.json` pins the versions. The pins follow the
  release line that `@azure/monitor-opentelemetry-exporter` depends on, so that npm installs one copy of `@opentelemetry/sdk-logs`. Upgrade
  them together. `next.config.ts` keeps `@opentelemetry/auto-instrumentations-node` out of the server bundle (`serverExternalPackages`) and
  bundles the hooks `import-in-the-middle` and `require-in-the-middle` (`transpilePackages`), so review both settings as well.

**Resource Attributes** (traces, metrics, and logs):

| Attribute                | Value                                                             |
| ------------------------ | ----------------------------------------------------------------- |
| `service.name`           | `"arolariu-website"`                                              |
| `service.namespace`      | `"arolariu.ro"`                                                   |
| `service.version`        | `COMMIT_SHA` (code fallback `"unknown"`)                          |
| `service.instance.id`    | `HOSTNAME`, `0.0.0.0` in the production image (else `node-<pid>`) |
| `deployment.environment` | `SITE_ENV` (code fallback `"development"`)                        |
| `cloud.role`             | `"website"`                                                       |
| `cloud.provider`         | `"azure"`                                                         |

`next.config.ts` inlines `COMMIT_SHA` and `SITE_ENV` at build time and turns an unset value into an empty string, so their code fallbacks do
not apply in a Next.js build. The `Dockerfile` sets `HOSTNAME=0.0.0.0` as the server's bind address, so every container reports that
instance ID unless the host overrides it. On traces and metrics, the SDK's environment, process, and host detectors add further attributes.

Application Insights joins `service.namespace` and `service.name` into the cloud role name `arolariu.ro.arolariu-website` and uses
`service.instance.id` as the role instance. It does not use `cloud.role`.

#### 2.2.2 Type System

##### Template Literal Types

```typescript
type SpanOperationType =
  | `http.server.${string}`
  | `http.client.${string}`
  | `db.${string}`
  | `cache.${string}`
  | `api.${string}`
  | `component.${string}`
  | `page.${string}`
  | `auth.${string}`
  | `validation.${string}`
  | `business.${string}`;

type MetricName =
  | `http.server.${string}`
  | `http.client.${string}`
  | `db.${string}`
  | `cache.${string}`
  | `api.${string}`
  | `user.${string}`
  | `page.${string}`
  | `component.${string}`
  | `business.${string}`
  | `website.${string}`
  | `arolariu.${string}`;
```

**Benefits**:

- TypeScript rejects names without an approved prefix at compile time
- The JSDoc of `SpanOperationType` lists the approved prefixes, and the editor shows it on hover
- Prevents a wrong prefix such as `"user-get"`, but not a typo after the prefix: `"api.usr.get"` compiles as well as `"api.user.get"`

##### Semantic Attribute Interfaces

```typescript
interface HttpAttributes {
  "http.method": HttpMethod;
  "http.status_code": number;
  "http.route"?: string;
  "http.url"?: string;
  "http.target"?: string;
  "server.address"?: string;
  "client.address"?: string;
  "http.user_agent"?: string;
}

interface NextJsAttributes {
  "next.render_context": RenderContext;
  "next.route"?: string;
  "next.page_type"?: "static" | "dynamic" | "isr";
  "next.server_components"?: boolean;
  "next.cache_hit"?: boolean;
  "next.runtime"?: "nodejs" | "edge";
}

interface DatabaseAttributes {
  "db.system": string;
  "db.operation": string;
  "db.name"?: string;
  "db.collection"?: string;
  "db.statement"?: string;
}

interface CacheAttributes {
  "cache.system": string;
  "cache.operation": "get" | "set" | "delete" | "clear";
  "cache.hit": boolean;
  "cache.key"?: string;
}

interface AuthAttributes {
  "user.authenticated": boolean;
  "user.role"?: string;
  "auth.method"?: string;
  "auth.provider"?: string;
}

interface ErrorAttributes {
  "error.type": string;
  "error.message": string;
  "error.stack"?: string;
  "error.handled": boolean;
}
```

**Compliance**: The HTTP and database interfaces mix current, legacy, and custom
[OpenTelemetry Semantic Conventions](https://opentelemetry.io/docs/specs/semconv/) keys (see §12.2). The Next.js, cache, and authentication
keys, `error.stack`, and `error.handled` are custom. `TelemetryAttributes` also accepts any string key, so attribute keys are not enforced.

#### 2.2.3 API Functions

##### Tracing API

```typescript
async function withSpan<T>(spanName: SpanOperationType, fn: (span: Span) => Promise<T>, attributes?: TelemetryAttributes): Promise<T>;

function addSpanEvent(name: string, attributes?: TelemetryAttributes): void;

function setSpanAttributes(attributes: TelemetryAttributes): void;

function recordSpanError(error: Error | unknown, message?: string): void;
```

`withSpan` sets the status to OK when `fn` resolves. When `fn` throws, it records the exception, sets the status to ERROR, and rethrows.
`recordSpanError` marks the active span, but `withSpan` overwrites that status with OK if the callback then returns normally. `withSpan`
always ends the span. `notFound()` and `redirect()` work by throwing, so call them outside `withSpan`. Without an active span,
`addSpanEvent`, `setSpanAttributes`, and `recordSpanError` do nothing.

##### Metrics API

```typescript
function createCounter(name: MetricName, description?: string, unit?: string): Counter;

function createHistogram(name: MetricName, description?: string, unit?: string): Histogram;

function createUpDownCounter(name: MetricName, description?: string, unit?: string): UpDownCounter;
```

Create each instrument once, at module scope.

##### Logging API

```typescript
function logWithTrace(level: LogLevel, message: string, attributes?: Record<string, unknown>, renderContext?: RenderContext): void;
```

Each call writes a JSON line to the console and, when a log exporter is configured, emits an OpenTelemetry log record through the
`arolariu.website.server` logger (severity text and number plus `app.log.context`, `app.log.trace_id`, and `app.log.span_id` attributes).
`compiler.removeConsole` in `next.config.ts` strips `console.log` and `console.debug` from production builds, so `info` entries reach only
the log exporter there.

**Production Optimization**: Debug logs are automatically suppressed in production:

```typescript
if (level === "debug" && process.env["NODE_ENV"] === "production") {
  return; // Skip debug logs in production
}
```

##### Lifecycle and Propagation API

```typescript
function startTelemetry(): void; // Starts the NodeSDK and logs the health-telemetry suppression status

async function stopTelemetry(): Promise<void>; // Shuts down the NodeSDK and the LoggerProvider

function injectTraceContextHeaders(headers: Headers): Headers;

function getTraceparentHeader(): string;

function getTracer(name?: string): Tracer; // Defaults to "arolariu-website"

function getMeter(name?: string): Meter; // Defaults to "arolariu-website"
```

- `stopTelemetry()` is also registered on `SIGTERM` and `SIGINT` when the module loads; the handlers then exit the process.
- `injectTraceContextHeaders()` injects the active context with the global propagator and mirrors the trace ID to `X-Request-Id` when that
  header is absent. It is used by `src/lib/utils.server.ts`, `src/lib/config/configProxy.ts`, and `src/app/api/health/route.ts`. Call the
  API with `fetchWithTimeout`, which does this for you. [RFC 2002](./2002-opentelemetry-backend-observability.md) describes how the API
  continues the trace.
- `getTraceparentHeader()` has no production callers; use `injectTraceContextHeaders()`.

#### 2.2.4 Semantic Helper Functions

```typescript
function createHttpServerAttributes(
  method: HttpMethod,
  statusCode: number,
  options?: {route?: string; target?: string; userAgent?: string; clientAddress?: string},
): HttpAttributes;

function createHttpClientAttributes(method: HttpMethod, url: string, statusCode?: number): Partial<HttpAttributes>;

function createNextJsAttributes(
  renderContext: RenderContext,
  options?: {
    route?: string;
    pageType?: "static" | "dynamic" | "isr";
    serverComponents?: boolean;
    cacheHit?: boolean;
    runtime?: "nodejs" | "edge";
  },
): NextJsAttributes;

function createDatabaseAttributes(
  system: string,
  operation: string,
  options?: {name?: string; collection?: string; statement?: string},
): DatabaseAttributes;

function createCacheAttributes(system: string, operation: "get" | "set" | "delete" | "clear", hit: boolean, key?: string): CacheAttributes;

function createAuthAttributes(authenticated: boolean, options?: {role?: string; method?: string; provider?: string}): AuthAttributes;

function createErrorAttributes(error: Error | unknown, handled: boolean): ErrorAttributes;
```

Spread a helper's result into the attribute object, as the examples in §3 do. Most helpers return an interface, which TypeScript does not
accept as a plain attribute record.

---

## 3. Implementation Examples

### 3.1 API Route Instrumentation

> **Illustrative example.** The production route is `sites/arolariu.ro/src/app/api/user/route.ts`. It records the counters
> `user.api.requests`, `user.guest.requests`, and `user.authenticated.requests` and the histogram `api.user.duration` (ms). It wraps the
> handler in an `api.user.get` span with child spans `api.user.authenticated` and `api.user.guest`. On error it calls
> `recordSpanError(error, "Failed to process /api/user request")` and returns guest fallback information with status 200, so `withSpan` ends
> the span with an OK status. The examples in §3.2–§3.4 have no live counterpart: only route handlers, Server Actions, and server utilities
> create spans, so the website emits no `component.*`, `page.*`, `db.*`, or `cache.*` spans.

```typescript
export async function GET(request: NextRequest) {
  return withSpan("api.user.get", async (span) => {
    // Set semantic attributes
    span.setAttributes({
      ...createHttpServerAttributes("GET", 200, {route: "/api/user"}),
      ...createNextJsAttributes("api", {runtime: "nodejs"}),
    });

    // Log with trace correlation
    logWithTrace("info", "Processing user request", undefined, "api");

    try {
      const {userId} = await auth();

      if (userId) {
        // Authenticated user flow
        const user = await currentUser();

        span.setAttributes({
          ...createAuthAttributes(true, {method: "clerk", provider: "clerk"}),
        });

        requestCounter.add(1, {
          ...createHttpServerAttributes("GET", 200, {route: "/api/user"}),
          ...createAuthAttributes(true, {method: "clerk"}),
        });

        return NextResponse.json(user);
      } else {
        // Guest user flow
        const guestToken = await createJwtToken({role: "guest"}, jwtSecret);

        span.setAttributes({
          ...createAuthAttributes(false, {method: "jwt", provider: "internal"}),
        });

        guestCounter.add(1, {
          ...createHttpServerAttributes("GET", 200, {route: "/api/user"}),
        });

        return NextResponse.json({token: guestToken});
      }
    } catch (error) {
      // Error handling with telemetry
      const errorAttrs = createErrorAttributes(error, true);
      logWithTrace("error", "Failed to process user request", {...errorAttrs}, "api");
      recordSpanError(error);

      return NextResponse.json({error: "Internal Server Error"}, {status: 500});
    }
  });
}
```

### 3.2 Server Component Instrumentation

```typescript
export default async function UserProfile({userId}: {userId: string}) {
  return withSpan("component.UserProfile", async (span) => {
    span.setAttributes({
      ...createNextJsAttributes("server", {
        serverComponents: true,
        pageType: "dynamic",
      }),
    });

    logWithTrace("debug", "Rendering user profile", {userId}, "server");

    const user = await fetchUser(userId);
    return <div>{user.name}</div>;
  });
}
```

### 3.3 Database Operation Instrumentation

```typescript
async function queryUsers(filters: UserFilters) {
  return withSpan("db.query", async (span) => {
    span.setAttributes({
      ...createDatabaseAttributes("postgresql", "SELECT", {
        collection: "users",
      }),
    });

    const startTime = Date.now();
    const users = await db.query("SELECT * FROM users WHERE ...");
    const duration = Date.now() - startTime;

    queryDurationHistogram.record(duration, {
      "db.system": "postgresql",
      "db.operation": "SELECT",
    });

    return users;
  });
}
```

### 3.4 Cache Operation Instrumentation

```typescript
async function getCachedUser(userId: string) {
  return withSpan("cache.get", async (span) => {
    const cached = await redis.get(`user:${userId}`);
    const hit = cached !== null;

    span.setAttributes({
      ...createCacheAttributes("redis", "get", hit, "user"),
    });

    if (hit) {
      cacheHitCounter.add(1, {"cache.system": "redis"});
      return JSON.parse(cached);
    }

    cacheMissCounter.add(1, {"cache.system": "redis"});
    const user = await fetchUser(userId);
    await redis.set(`user:${userId}`, JSON.stringify(user));

    return user;
  });
}
```

---

## 4. Type Safety Guarantees

### 4.1 Compile-Time Enforcement

```typescript
// ✅ Valid: Follows naming convention
await withSpan("api.user.get", async (span) => {
  /* ... */
});

// ❌ TypeScript error: Invalid span name
await withSpan("user-get", async (span) => {
  /* ... */
});
//           ~~~~~~~~~~
// Argument of type '"user-get"' is not assignable to parameter of type 'SpanOperationType'

// ✅ Valid: Correct log level
logWithTrace("info", "Message", {}, "api");

// ❌ TypeScript error: Invalid log level
logWithTrace("information", "Message", {}, "api");
//           ~~~~~~~~~~~~~
// Argument of type '"information"' is not assignable to parameter of type 'LogLevel'

// ✅ Valid: Correct HTTP method
const attrs = createHttpServerAttributes("GET", 200);

// ❌ TypeScript error: Invalid HTTP method
const attrs = createHttpServerAttributes("get", 200);
//                                        ~~~~~
// Argument of type '"get"' is not assignable to parameter of type 'HttpMethod'
```

### 4.2 IntelliSense Support

Log levels (`debug`, `info`, `warn`, `error`), render contexts (`server`, `client`, `edge`, `api`), and HTTP methods are string-literal
unions, so editors can complete them. Span and metric names are template-literal types: the compiler checks the prefix only.

- **Span names**: No completion; the compiler checks prefixes like `api.`, `http.server.`, `db.`
- **Metric names**: No completion; the compiler checks the prefix in the same way
- **Log levels**: `debug`, `info`, `warn`, `error`
- **Render contexts**: `server`, `client`, `edge`, `api`
- **Attribute keys**: Semantic attribute keys, where a function takes `TelemetryAttributes`; any other string key compiles too

---

## 5. Performance Considerations

### 5.1 Overhead Analysis

This repository records no overhead measurements for the telemetry stack, so the table describes the work instead of its duration.

| Operation         | Overhead                                                      | Mitigation Strategy                             |
| ----------------- | ------------------------------------------------------------- | ----------------------------------------------- |
| Span creation     | In memory; the request does not wait for the export           | Batch span processor (reduces network calls)    |
| Metric recording  | In memory; values are combined until the next export          | Periodic export (60s intervals)                 |
| Log correlation   | Reads the active span and writes one JSON line to the console | Conditional debug logging (production-disabled) |
| Attribute setting | In memory; one object per helper call                         | Helper functions create minimal attributes      |

### 5.2 Production Optimizations

1. **Batch Exporting**: Spans and log records are batched before export
2. **Debug Log Suppression**: Debug logs are skipped in production
3. **Serialization**: Batched OTLP/HTTP (JSON) export locally; Azure Monitor exporters in production
4. **On-Demand Lookup**: `getTracer()` and `getMeter()` read the global OpenTelemetry API on each call
5. **Low-Cardinality Attributes**: Helpers and guidelines discourage high-cardinality attributes

### 5.3 Resource Requirements

This repository records no resource measurements either. The code and the defaults of the pinned SDK packages set these limits:

- **Memory**: The span queue and the log queue each hold at most 2,048 entries and drop any further ones. Each metric keeps at most 2,000
  attribute combinations, one of which collects the overflow
- **CPU**: Instrumentation, serialization, and export run in the website's own Node.js process
- **Network**: Spans leave within about 5 seconds and log records within about 1 second, in batches of up to 512; metrics leave every 60
  seconds. The volume depends on traffic

---

## 6. Configuration

### 6.1 Environment Variables

```bash
# Production: Azure Monitor exporters (take precedence over OTLP)
APPLICATIONINSIGHTS_CONNECTION_STRING=<set by infra/Azure/Bicep/sites/arolariu-ro.bicep>
AZURE_CLIENT_ID=<managed identity client ID for DefaultAzureCredential>

# Optional: local OTLP collector. createExporters() applies no default; the code appends /v1/traces, /v1/metrics, and /v1/logs.
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318

# When neither APPLICATIONINSIGHTS_CONNECTION_STRING nor OTEL_EXPORTER_OTLP_ENDPOINT is set, NodeSDK falls back to its environment
# defaults and still exports traces and metrics over OTLP (HTTP/protobuf) to http://localhost:4318. These turn that fallback off.
# OTEL_TRACES_EXPORTER=none also leaves no tracer provider, so no new traces start and no traceparent is generated.
# In all three exporter modes NodeSDK also creates its own default OTLP log exporter; website code never logs through it.
OTEL_TRACES_EXPORTER=none
OTEL_METRICS_EXPORTER=none
OTEL_LOGS_EXPORTER=none

# Optional: health-probe telemetry suppression for /health, /api/health, and /api/ready (default on; only "false" disables it)
OTEL_SUPPRESS_HEALTH_TELEMETRY=true

# Resource attributes (service.name is set in code to "arolariu-website"; service.namespace is "arolariu.ro"; see §2.2.1 for fallbacks)
COMMIT_SHA=<git sha>   # service.version
HOSTNAME=<host>        # service.instance.id
SITE_ENV=PRODUCTION    # deployment.environment ("DEVELOPMENT" or "PRODUCTION")

# Optional: read by the OpenTelemetry SDK, not by website code
OTEL_SDK_DISABLED=true               # Turns NodeSDK off, as the container smoke test does; the separate log provider still exports
OTEL_TRACES_SAMPLER=<sampler>        # Default: parent-based, always on
OTEL_SERVICE_NAME=<name>             # Overrides service.name on traces and metrics, not on logs
OTEL_RESOURCE_ATTRIBUTES=<key=value> # Overrides the other resource attributes on traces and metrics, not on logs
OTEL_LOG_LEVEL=<level>               # Turns on the SDK's own diagnostic log

# Node environment (debug logs are skipped when "production")
NODE_ENV=production
```

The SDK starts before the website loads its configuration from exp (§6.2), so exporter settings must be in the process environment.

### 6.2 Initialization

```typescript
// src/instrumentation.ts
export async function register(): Promise<void> {
  if (process.env["NEXT_RUNTIME"] === "nodejs") {
    // Dynamic import to avoid bundling telemetry code in client bundles
    const {startTelemetry} = await import("@/instrumentation.server");
    startTelemetry();
    console.log(">>> 🔭 OpenTelemetry has been initialized for the Node.js runtime!");

    const {initializeRuntimeEnvironmentConfiguration} = await import("./lib/config/configProxy");
    await initializeRuntimeEnvironmentConfiguration();
  }

  console.log(">>> Instrumentation has been registered!");
}
```

**Next.js Integration**: The `register()` function is called automatically by Next.js 16 before application bootstrap.

---

## 7. Observability Backend Integration

### 7.1 Supported Backends

Exporters are selected at startup by `createExporters()`. Azure Monitor (Application Insights) is used when
`APPLICATIONINSIGHTS_CONNECTION_STRING` is set, which is the production path configured in `infra/Azure/Bicep/sites/arolariu-ro.bicep`. OTLP
HTTP is used when `OTEL_EXPORTER_OTLP_ENDPOINT` is set. Otherwise `createExporters()` selects no exporter and the SDK's environment defaults
apply (§6.1). The code supports two destinations: Azure Monitor, and one OTLP/HTTP endpoint that receives traces, metrics, and logs as JSON.
These backends can receive the data:

| Backend                    | Traces | Metrics | Logs | Notes                                                                                        |
| -------------------------- | ------ | ------- | ---- | -------------------------------------------------------------------------------------------- |
| Azure Application Insights | ✅     | ✅      | ✅   | Production (Azure Monitor exporters, managed identity)                                       |
| Any OTLP/HTTP receiver     | ✅     | ✅      | ✅   | The receiver must accept OTLP over HTTP with JSON for all signals                            |
| Jaeger                     | ✅     | ❌      | ❌   | Native OTLP support in v1.35+                                                                |
| Prometheus                 | ❌     | ✅      | ❌   | Via OpenTelemetry Collector, or its own OTLP receiver (`--web.enable-otlp-receiver`)         |
| Grafana Tempo              | ✅     | ❌      | ❌   | Native OTLP support                                                                          |
| Grafana Loki               | ❌     | ❌      | ✅   | Via OpenTelemetry Collector                                                                  |
| Elastic APM                | ✅     | ✅      | ✅   | Via OpenTelemetry Collector; its own OTLP/HTTP intake (8.0+) accepts Protobuf, not JSON      |
| Datadog                    | ✅     | ✅      | ✅   | Via Datadog Agent with OTLP receiver                                                         |
| New Relic                  | ✅     | ✅      | ✅   | Native OTLP support (Protobuf recommended); needs an API key in `OTEL_EXPORTER_OTLP_HEADERS` |
| Honeycomb                  | ✅     | ✅      | ✅   | Native OTLP support; needs an API key in `OTEL_EXPORTER_OTLP_HEADERS`                        |

The website sends all three signals to the same endpoint, so put a Collector (§7.2) in front of a backend that does not accept all of them.
Only Azure Application Insights is configured in this repository, and none of the other backends is tested here.

### 7.2 OpenTelemetry Collector

For local development, an OpenTelemetry Collector can receive OTLP data (example configuration, not part of this repository):

```yaml
# otel-collector-config.yaml
receivers:
  otlp:
    protocols:
      http:
        endpoint: 0.0.0.0:4318

processors:
  batch:
    timeout: 10s
    send_batch_size: 1024

exporters:
  otlp_grpc/jaeger: # named "otlp" in older Collector versions
    endpoint: jaeger:4317
    tls:
      insecure: true
  prometheus:
    endpoint: 0.0.0.0:9090
  debug: {}

service:
  pipelines:
    traces:
      receivers: [otlp]
      processors: [batch]
      exporters: [otlp_grpc/jaeger]
    metrics:
      receivers: [otlp]
      processors: [batch]
      exporters: [prometheus]
    logs:
      receivers: [otlp]
      processors: [batch]
      exporters: [debug]
```

The website exports all three signals, so the Collector needs a pipeline for each. Its core distribution has no Jaeger exporter, so traces
go to Jaeger over OTLP, and `debug` prints the logs.

---

## 8. Testing and Validation

### 8.1 Type Safety Validation

```bash
# Compile TypeScript to verify type safety (runs next typegen, then tsc --noEmit)
npm run typecheck --workspace @arolariu/website

# Run linter with strict rules
npm run lint
```

### 8.2 Runtime Validation

```bash
# Start local OpenTelemetry Collector (its default configuration prints what it receives)
docker run -p 4318:4318 otel/opentelemetry-collector:latest

# Start the development server with the code's OTLP exporters enabled
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 npm run dev:website

# Make requests and verify telemetry data (the dev server uses --experimental-https; trailingSlash redirects /api/user)
curl -k https://localhost:3000/api/user/
```

In development, the startup line that begins with `>>> 📡` names the selected exporter. No test covers the SDK configuration, so repeat this
check after you change it and confirm that traces, metrics, and logs arrive.

### 8.3 Automated Tests

No test asserts on the SDK module directly. `sites/arolariu.ro/vitest.config.ts` defines three projects. The `website` project aliases
`@/instrumentation.server` to `tests/stubs/instrumentation.server.ts`, where the helpers are `vi.fn` stubs. The `server-http` project loads
the real module, with `APPLICATIONINSIGHTS_CONNECTION_STRING` and `OTEL_EXPORTER_OTLP_ENDPOINT` set to empty strings, while it tests the
invoice actions. The `website-lean` project has no server aliases and includes the colocated `src/lib/telemetry/healthPolicy.test.ts`, which
covers health-probe suppression. Coverage excludes `instrumentation.server.ts` and `instrumentation.ts`.
`src/workers/host/telemetryBridge.test.ts` covers the Web Worker telemetry bridge, which logs to the console and is not yet wired to
OpenTelemetry.

Storybook replaces the module with `.storybook/mocks/instrumentation.server.ts`. Update the stub and the mock when you add or remove an
export.

---

## 9. Migration Guide

### 9.1 From Untyped to Typed Telemetry

**Before (untyped)**:

```typescript
await withSpan("user-get", async (span) => {
  span.setAttribute("method", "get");
  span.setAttribute("status", 200);
  logWithTrace("info", "Processing request");
});
```

**After (type-safe)**:

```typescript
await withSpan("api.user.get", async (span) => {
  span.setAttributes({
    ...createHttpServerAttributes("GET", 200, {route: "/api/user"}),
    ...createNextJsAttributes("api", {runtime: "nodejs"}),
  });
  logWithTrace("info", "Processing request", undefined, "api");
});
```

### 9.2 Incremental Adoption

1. **Phase 1**: Install OpenTelemetry dependencies
2. **Phase 2**: Initialize SDK in `instrumentation.ts`
3. **Phase 3**: Add type-safe telemetry to critical paths (API routes, Server Actions)
4. **Phase 4**: Expand to server components; client components need a browser SDK (§10.1)
5. **Phase 5**: Add custom metrics and business logic spans

Phases 1 and 2 are complete. Phase 3 covers the `/api/user` route and the invoice Server Actions. Phase 5 has started with the metrics in
Appendix B. Phase 4 is open.

---

## 10. Limitations and Future Work

### 10.1 Current Limitations

1. **Edge Runtime**: Not instrumented — the SDK is started only for the Node.js runtime
2. **Client-Side**: Requires separate browser SDK for client component instrumentation
3. **Log Export**: OpenTelemetry log records are exported only when an exporter is configured (Azure Monitor in production, OTLP locally);
   otherwise logs reach only the console as JSON. Production builds keep only the `warn` and `error` console lines (§2.2.3)
4. **Sampling**: No sampler is configured in code, so the SDK default (parent-based, always on) applies unless `OTEL_TRACES_SAMPLER` is set.
   Health-probe requests are ignored
5. **Handled Errors**: `withSpan` ends a span with an OK status whenever its callback returns. The invoice Server Actions return error
   results instead of throwing, so their failed calls appear in span events and logs, not in the span status

### 10.2 Future Enhancements

1. **Trace Sampling**: Implement tail-based sampling for high-traffic scenarios
2. **Browser SDK**: Add `@opentelemetry/sdk-trace-web` for client-side tracing
3. **Custom Samplers**: Implement business-logic-aware sampling strategies
4. **Baggage Propagation**: Set W3C Baggage entries for cross-service context propagation (the default NodeSDK propagator supports the
   `baggage` header, but no code sets baggage entries)
5. **Exemplars**: Link metrics to traces for deeper correlation

---

## 11. Security Considerations

### 11.1 Sensitive Data Handling

**⚠️ CRITICAL**: Never log or trace sensitive data:

```typescript
// ❌ BAD: Logs sensitive information
logWithTrace("info", "User login", {password: user.password});

// ✅ GOOD: Logs only non-sensitive identifiers
logWithTrace("info", "User login", {userId: user.id});
```

Credentials, tokens, personal data such as email addresses, request and response bodies, file names, and storage URLs are all sensitive.
Record an internal identifier, a count, a status, or a duration instead.

### 11.2 Attribute Redaction

Each caller keeps sensitive data out of attributes. An attribute processor could redact it in addition. This sketch shows the idea; a
complete one must also implement the remaining `SpanProcessor` methods and handle attributes added after `onStart`:

```typescript
// Future enhancement
class SensitiveDataProcessor implements SpanProcessor {
  onStart(span: Span) {
    // Redact sensitive attributes
    const attrs = span.attributes;
    if ("user.email" in attrs) {
      span.setAttribute("user.email", "[REDACTED]");
    }
  }
}
```

### 11.3 Transport Security

Production exports through Azure Monitor and authenticates with managed identity. The OTLP exporters are configured with an endpoint only.
If OTLP is ever used in production:

- **HTTPS Only**: Configure OTLP exporters with HTTPS endpoints
- **Authentication**: Use API keys (`OTEL_EXPORTER_OTLP_HEADERS`) or mTLS for collector authentication
- **Network Policies**: Restrict collector access to internal network only

---

## 12. Compliance and Standards

### 12.1 OpenTelemetry Specification

This implementation builds on the following specifications (see §12.2 for where attribute keys diverge):

- [OpenTelemetry Specification](https://opentelemetry.io/docs/specs/otel/)
- [OpenTelemetry Semantic Conventions](https://opentelemetry.io/docs/specs/semconv/)
- [W3C Trace Context](https://www.w3.org/TR/trace-context/)
- [W3C Baggage](https://www.w3.org/TR/baggage/) (propagated by the default NodeSDK propagator; no code sets baggage entries)

### 12.2 Semantic Convention Alignment

| Domain    | Convention                                                                               | Compliance                                                                                                                                                       |
| --------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HTTP      | [HTTP Semantic Conventions](https://opentelemetry.io/docs/specs/semconv/http/)           | ⚠️ Partial (legacy attribute keys: `http.method`, `http.status_code`, `http.url`, `http.target`, `http.user_agent`)                                              |
| Database  | [Database Semantic Conventions](https://opentelemetry.io/docs/specs/semconv/database/)   | ⚠️ Partial (legacy attribute keys: `db.system`, `db.operation`, `db.name`, `db.statement`; `db.collection` is custom, the convention being `db.collection.name`) |
| RPC       | [RPC Semantic Conventions](https://opentelemetry.io/docs/specs/semconv/rpc/)             | ❌ Not implemented (no RPC attributes are defined)                                                                                                               |
| Messaging | [Messaging Semantic Conventions](https://opentelemetry.io/docs/specs/semconv/messaging/) | ❌ Not applicable                                                                                                                                                |

The installed HTTP and undici instrumentations emit the current keys (for example `http.request.method` and `url.full`), so helper
attributes and auto-instrumented spans use different keys for the same values.

---

## 13. References

### 13.1 OpenTelemetry Documentation

- [OpenTelemetry JavaScript SDK](https://opentelemetry.io/docs/languages/js/)
- [OpenTelemetry Node.js Auto-Instrumentation](https://github.com/open-telemetry/opentelemetry-js-contrib/tree/main/metapackages/auto-instrumentations-node)
- [OTLP Specification](https://opentelemetry.io/docs/specs/otlp/)

### 13.2 Next.js Integration

- [Next.js 16 Instrumentation](https://nextjs.org/docs/app/guides/instrumentation)
- [Next.js Edge Runtime](https://nextjs.org/docs/app/api-reference/edge)

### 13.3 TypeScript Resources

- [Template Literal Types](https://www.typescriptlang.org/docs/handbook/2/template-literal-types.html)
- [Type Guards and Narrowing](https://www.typescriptlang.org/docs/handbook/2/narrowing.html)

---

## 14. Conclusion

This RFC documents the observability system built on the OpenTelemetry packages declared for the website runtime, with a typed API for
Next.js 16 server code. The type system checks name prefixes and literal values such as log levels and HTTP methods; it does not check
attribute keys.

**Key Achievements**:

- ✅ Type-safe API with compile-time prefix checks
- ✅ Semantic-convention attribute interfaces and helpers (HTTP and database use legacy keys; see §12.2)
- ✅ Next.js architecture awareness: render-context labels (`server`, `client`, `edge`, `api`); only the Node.js runtime is instrumented
- ✅ Low-overhead export: batched spans and logs, periodic metrics
- ✅ Azure Monitor exporters in production; standards-compliant OTLP HTTP exporters for local collectors
- ✅ Comprehensive helper functions
- ✅ Production configuration with managed identity

The system is extensible and configured for production. §10 lists its current limits.

---

## Appendix A: Complete Type System Reference

```typescript
// Core types
type LogLevel = "debug" | "info" | "warn" | "error";
type RenderContext = "server" | "client" | "edge" | "api";
type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS";
type HttpStatusCategory = "success" | "redirect" | "client_error" | "server_error";

// Template literal types
type SpanOperationType =
  | `http.server.${string}`
  | `http.client.${string}`
  | `db.${string}`
  | `cache.${string}`
  | `api.${string}`
  | `component.${string}`
  | `page.${string}`
  | `auth.${string}`
  | `validation.${string}`
  | `business.${string}`;

type MetricName =
  | `http.server.${string}`
  | `http.client.${string}`
  | `db.${string}`
  | `cache.${string}`
  | `api.${string}`
  | `user.${string}`
  | `page.${string}`
  | `component.${string}`
  | `business.${string}`
  | `website.${string}`
  | `arolariu.${string}`;

// Semantic attribute interfaces
interface HttpAttributes {
  "http.method": HttpMethod;
  "http.status_code": number;
  "http.route"?: string;
  "http.url"?: string;
  "http.target"?: string;
  "server.address"?: string;
  "client.address"?: string;
  "http.user_agent"?: string;
}

interface NextJsAttributes {
  "next.render_context": RenderContext;
  "next.route"?: string;
  "next.page_type"?: "static" | "dynamic" | "isr";
  "next.server_components"?: boolean;
  "next.cache_hit"?: boolean;
  "next.runtime"?: "nodejs" | "edge";
}

interface DatabaseAttributes {
  "db.system": string;
  "db.operation": string;
  "db.name"?: string;
  "db.collection"?: string;
  "db.statement"?: string;
}

interface CacheAttributes {
  "cache.system": string;
  "cache.operation": "get" | "set" | "delete" | "clear";
  "cache.hit": boolean;
  "cache.key"?: string;
}

interface AuthAttributes {
  "user.authenticated": boolean;
  "user.role"?: string;
  "auth.method"?: string;
  "auth.provider"?: string;
}

interface ErrorAttributes {
  "error.type": string;
  "error.message": string;
  "error.stack"?: string;
  "error.handled": boolean;
}

type SemanticAttributes = Partial<
  HttpAttributes & NextJsAttributes & DatabaseAttributes & CacheAttributes & AuthAttributes & ErrorAttributes
>;

type TelemetryAttributes = SemanticAttributes | Record<string, string | number | boolean>;

// Option and log entry shapes (SpanOptions, MetricOptions, and HttpStatusCategory are exported but unused)
interface SpanOptions {
  name: SpanOperationType;
  attributes?: TelemetryAttributes;
  kind?: "internal" | "server" | "client" | "producer" | "consumer";
}

interface MetricOptions {
  name: MetricName;
  description?: string;
  unit?: string;
}

interface LogEntry {
  timestamp: string;
  level: LogLevel;
  message: string;
  traceId?: string;
  spanId?: string;
  context?: RenderContext;
  [key: string]: unknown;
}
```

---

## Appendix B: Metric Naming Conventions

| Metric Type        | Naming Pattern           | Example                       | Unit |
| ------------------ | ------------------------ | ----------------------------- | ---- |
| Request Count      | `<component>.requests`   | `user.api.requests`           | `1`  |
| Duration           | `<component>.duration`   | `db.query.duration`           | `ms` |
| Active Connections | `<component>.active`     | `http.server.active`          | `1`  |
| Cache Hits         | `cache.<system>.hits`    | `cache.redis.hits`            | `1`  |
| Cache Misses       | `cache.<system>.misses`  | `cache.redis.misses`          | `1`  |
| Error Count        | `<component>.errors`     | `api.user.errors`             | `1`  |
| Queue Size         | `<component>.queue_size` | `business.invoice.queue_size` | `1`  |

Hand-written metrics emitted today: `src/app/api/user/route.ts` records the counters `user.api.requests`, `user.guest.requests`, and
`user.authenticated.requests` and the histogram `api.user.duration` (`ms`); `src/app/api/health/route.ts` records the counter
`arolariu.health.check.failures` (`{failure}`). The auto-instrumentations add their own metrics, such as request durations. The other
examples in the table are illustrative.

---

**Document Version**: 1.1.0 **Last Updated**: 2026-12-31 **Reviewed By**: arolariu **Status**: ✅ Implemented and Production-Ready
