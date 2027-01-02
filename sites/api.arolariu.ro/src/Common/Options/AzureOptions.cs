namespace arolariu.Backend.Common.Options;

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
