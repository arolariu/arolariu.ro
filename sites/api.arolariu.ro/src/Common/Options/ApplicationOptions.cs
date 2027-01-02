namespace arolariu.Backend.Common.Options;

/// <summary>
/// Provides the foundational configuration structure for the arolariu.ro backend application.
/// This abstract base class defines all configuration properties the application consumes.
/// </summary>
/// <remarks>
/// <para>
/// This class serves as the configuration contract for the application, organizing settings into logical groups:
/// - Azure infrastructure configuration (tenants, authentication)
/// - External service endpoints (storage, databases, AI services)
/// - Security and authentication settings (JWT configuration)
/// </para>
/// <para>
/// <see cref="AzureOptions"/> is the concrete implementation and the only one the application registers.
/// </para>
/// <para>
/// The exp configuration service is the only source of these values: the host reads them from exp at startup and
/// <c>ExpRefreshService</c> keeps the run-time ones current. The exp snapshot is registered after the default configuration
/// providers, so an appsettings entry or an <c>AzureOptions__*</c> environment variable cannot replace a value exp supplies;
/// a property exp does not provide at startup keeps the default defined in this class, and a key missing from a later refresh keeps
/// its previous value. Only the bootstrap that locates exp
/// (<c>EXP_PROXY_URL</c>, <c>AZURE_CLIENT_ID</c>, <c>INFRA</c>) is read from the process environment.
/// </para>
/// <para>
/// All sensitive information (connection strings, API keys, secrets) is held by exp and must never be committed to source control.
/// </para>
/// </remarks>
public abstract class ApplicationOptions
{
  #region General Azure Configuration
  /// <summary>
  /// Gets or sets the Azure Active Directory tenant identifier.
  /// This GUID identifies the Azure AD tenant for authentication and authorization operations.
  /// </summary>
  /// <value>
  /// A GUID string representing the Azure AD tenant ID. Required for Azure-based authentication.
  /// For local development, this may be empty if using alternative authentication mechanisms.
  /// </value>
  /// <remarks>
  /// The tenant ID is used for:
  /// - Azure AD authentication and token validation
  /// - Multi-tenant application scenarios
  /// - Azure service-to-service authentication
  /// - Managed Identity configuration in Azure deployments
  /// </remarks>
  public string TenantId { get; set; } = string.Empty;
  #endregion

  #region Storage endpoints
  /// <summary>
  /// Gets or sets the complete endpoint URI for the storage account.
  /// This endpoint provides programmatic access to blob, queue, and table storage services.
  /// </summary>
  /// <value>
  /// A URI string for the storage account endpoint.
  /// For cloud deployments: Azure Storage endpoint (e.g., "https://mystorageaccount.blob.core.windows.net/")
  /// For local development: Azurite emulator endpoint (e.g., "http://127.0.0.1:10000/devstoreaccount1")
  /// </value>
  /// <remarks>
  /// <para>
  /// Storage services accessed through this endpoint:
  /// - Blob storage for unstructured data and files
  /// - Queue storage for reliable message processing
  /// - Table storage for NoSQL data scenarios
  /// - File storage for shared file system access
  /// </para>
  /// <para>
  /// Performance and reliability considerations:
  /// - Configure appropriate redundancy levels (LRS, GRS, RA-GRS)
  /// - Implement retry policies for transient failures
  /// - Monitor storage metrics and implement lifecycle policies
  /// </para>
  /// </remarks>
  public string StorageAccountEndpoint { get; set; } = string.Empty;

  /// <summary>
  /// Gets or sets the connection string for the relational SQL database.
  /// This database stores structured business data requiring ACID compliance and complex queries.
  /// </summary>
  /// <value>
  /// A connection string for the SQL database.
  /// For cloud deployments: Azure SQL Database connection string with managed identity or SQL authentication
  /// For local development: SQL Server Express or LocalDB connection string
  /// </value>
  /// <remarks>
  /// <para>
  /// The SQL database typically contains:
  /// - User account and profile information
  /// - Transactional business data requiring consistency
  /// - Configuration data with complex relationships
  /// - Audit logs and compliance tracking information
  /// </para>
  /// <para>
  /// Security and performance considerations:
  /// - Use managed identities or Azure AD authentication when possible
  /// - Implement connection pooling and retry logic
  /// - Configure appropriate backup and disaster recovery
  /// - Monitor query performance and optimize indexes
  /// - Encrypt sensitive data at rest and in transit
  /// </para>
  /// </remarks>
  public string SqlConnectionString { get; set; } = string.Empty;

  /// <summary>
  /// Gets or sets the connection string for the NoSQL document database.
  /// This database provides scalable storage for flexible schema documents and high-throughput scenarios.
  /// </summary>
  /// <value>
  /// A connection string for the NoSQL database.
  /// For cloud deployments: Azure Cosmos DB connection string with account key or managed identity
  /// For local development: Cosmos DB Emulator connection string or alternative NoSQL database
  /// </value>
  /// <remarks>
  /// <para>
  /// The NoSQL database is optimized for:
  /// - Document storage with flexible schemas
  /// - High-throughput read and write operations
  /// - Global distribution and multi-region replication
  /// - Real-time analytics and reporting scenarios
  /// </para>
  /// <para>
  /// Design considerations:
  /// - Partition strategy for optimal performance and cost
  /// - Consistency levels appropriate for business requirements
  /// - Indexing policies for query optimization
  /// - Request unit (RU) provisioning and auto-scaling
  /// - Data modeling for NoSQL efficiency
  /// </para>
  /// </remarks>
  public string NoSqlConnectionString { get; set; } = string.Empty;
  #endregion

  #region Open Telemetry configuration
  /// <summary>
  /// Gets or sets the endpoint for Application Insights telemetry collection.
  /// This endpoint receives application metrics, logs, and distributed tracing data for monitoring and diagnostics.
  /// </summary>
  /// <value>
  /// A string representing the Application Insights connection string or instrumentation key.
  /// For cloud deployments: Azure Application Insights connection string
  /// For local development: Local telemetry endpoint or disabled telemetry collection
  /// </value>
  /// <remarks>
  /// <para>
  /// Telemetry data collected includes:
  /// - Application performance metrics and response times
  /// - Error rates and exception details
  /// - Distributed traces across service boundaries
  /// - Custom business metrics and events
  /// - User behavior and usage analytics
  /// </para>
  /// <para>
  /// Monitoring benefits:
  /// - Proactive identification of performance issues
  /// - Root cause analysis for production problems
  /// - Capacity planning and resource optimization
  /// - User experience insights and improvements
  /// - Compliance with SLA requirements
  /// </para>
  /// </remarks>
  public string ApplicationInsightsEndpoint { get; set; } = string.Empty;
  #endregion

  #region Cognitive Services configuration
  /// <summary>
  /// Gets or sets the endpoint URI for Azure Cognitive Services.
  /// This endpoint provides access to AI services for computer vision, text analysis, and machine learning capabilities.
  /// </summary>
  /// <value>
  /// A URI string for the Cognitive Services endpoint.
  /// For cloud deployments: Azure Cognitive Services endpoint (e.g., "https://myregion.api.cognitive.microsoft.com/")
  /// For local development: Alternative ML service endpoint or mock service for testing
  /// </value>
  /// <remarks>
  /// <para>
  /// Cognitive Services capabilities include:
  /// - Optical Character Recognition (OCR) for document processing
  /// - Computer vision for image analysis and classification
  /// - Text analytics for sentiment and entity extraction
  /// - Language translation and localization services
  /// - Form recognition for structured document processing
  /// </para>
  /// <para>
  /// Integration considerations:
  /// - Handle service quotas and rate limiting
  /// - Implement fallback strategies for service unavailability
  /// - Optimize requests to minimize costs and latency
  /// - Ensure data privacy compliance for processed content
  /// </para>
  /// </remarks>
  public string CognitiveServicesEndpoint { get; set; } = string.Empty;

  /// <summary>
  /// Gets or sets the API key for authenticating with Cognitive Services.
  /// This key enables secure access to AI capabilities and ensures proper usage tracking and billing.
  /// </summary>
  /// <value>
  /// A string representing the Cognitive Services subscription key.
  /// This value should be stored securely and retrieved from the secrets endpoint.
  /// </value>
  /// <remarks>
  /// Key management best practices:
  /// - Store securely in Azure Key Vault or equivalent secrets storage
  /// - Use separate keys for different environments (dev, staging, production)
  /// - Monitor key usage and regenerate periodically
  /// - Implement key rotation without service interruption
  /// - Track usage against quotas and billing limits
  /// </remarks>
  public string CognitiveServicesKey { get; set; } = string.Empty;
  #endregion

  #region Auth options
  /// <summary>
  /// Gets or sets the JWT token issuer identifier.
  /// This value identifies the authentication authority that issues tokens for the application.
  /// </summary>
  /// <value>
  /// A string representing the JWT issuer (iss claim).
  /// Typically the application's domain or a unique identifier for the authentication service.
  /// </value>
  /// <remarks>
  /// <para>
  /// The JWT issuer is used for:
  /// - Token validation and trust establishment
  /// - Multi-tenant authentication scenarios
  /// - Integration with external identity providers
  /// - Security auditing and token lifecycle management
  /// </para>
  /// <para>
  /// The issuer must be consistent across all application instances and
  /// should be verified during token validation to prevent token replay attacks.
  /// </para>
  /// </remarks>
  public string JwtIssuer { get; set; } = string.Empty;

  /// <summary>
  /// Gets or sets the JWT token audience identifier.
  /// This value specifies the intended recipients of the JWT tokens issued for this application.
  /// </summary>
  /// <value>
  /// A string representing the JWT audience (aud claim).
  /// Typically the application's identifier or API endpoint that should accept the token.
  /// </value>
  /// <remarks>
  /// <para>
  /// The JWT audience ensures:
  /// - Tokens are only accepted by intended recipients
  /// - Protection against token misuse across different applications
  /// - Clear identification of token scope and purpose
  /// - Compliance with OAuth 2.0 and OpenID Connect standards
  /// </para>
  /// <para>
  /// Applications should validate the audience claim to ensure tokens
  /// are intended for their specific service or API endpoints.
  /// </para>
  /// </remarks>
  public string JwtAudience { get; set; } = string.Empty;

  /// <summary>
  /// Gets or sets the secret key used for JWT token signing and validation.
  /// This cryptographic key ensures token integrity and authenticity.
  /// </summary>
  /// <value>
  /// A string representing the JWT signing secret.
  /// This value must be stored securely and retrieved from the secrets endpoint.
  /// Should be a cryptographically strong random string of sufficient length.
  /// </value>
  /// <remarks>
  /// <para>
  /// Critical security requirements:
  /// - Must be stored in Azure Key Vault or equivalent secure storage
  /// - Should be at least 256 bits (32 characters) for HS256 algorithm
  /// - Must be identical across all application instances for token validation
  /// - Should be rotated regularly with coordinated deployment
  /// - Never commit to source control or expose in logs
  /// </para>
  /// <para>
  /// Key rotation strategy:
  /// - Support multiple keys during rotation periods
  /// - Implement graceful key rollover without service interruption
  /// - Monitor token validation failures during rotation
  /// - Maintain key version history for audit purposes
  /// </para>
  /// </remarks>
  public string JwtSecret { get; set; } = string.Empty;
  #endregion

}

/// <summary>
/// Provides configuration options specifically for Azure cloud-based deployments.
/// This class inherits all base configuration properties and may include Azure-specific extensions in the future.
/// </summary>
/// <remarks>
/// <para>
/// AzureOptions is designed for production deployments leveraging Microsoft Azure services:
/// - Azure Active Directory for authentication and authorization
/// - Azure Key Vault for secrets management
/// - Azure App Configuration for centralized configuration
/// - Azure Storage for blob and file storage
/// - Azure SQL Database and Cosmos DB for data persistence
/// - Azure Cognitive Services and OpenAI for AI capabilities
/// </para>
/// <para>
/// This class currently inherits all functionality from <see cref="ApplicationOptions"/>
/// but provides a distinct type for dependency injection and configuration binding.
/// Future Azure-specific features and optimizations will be added to this class.
/// </para>
/// </remarks>
public sealed class AzureOptions : ApplicationOptions
{
}
