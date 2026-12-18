namespace arolariu.Backend.Domain.Tests.Invoices.Services.Foundation;

using System;
using System.Threading;
using System.Threading.Tasks;

using arolariu.Backend.Domain.Invoices.Brokers.DatabaseBroker;
using arolariu.Backend.Domain.Invoices.DDD.Entities.Merchants.Exceptions.Outer.Foundation;
using arolariu.Backend.Domain.Invoices.Services.Foundation.MerchantStorage;
using arolariu.Backend.Domain.Tests.Invoices.Helpers;

using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.VisualStudio.TestTools.UnitTesting;

using Moq;

/// <summary>
/// Covers the remaining public null-identifier storage validation path that is reachable through nullable parameters.
/// </summary>
/// <remarks>
/// Invalid identifiers are classified as validation failures before the broker is invoked.
/// </remarks>
[TestClass]
public sealed class StorageNullIdentifierCoverageTests
{
  /// <summary>
  /// Verifies parent-company identifier validation rejects null values on merchant delete.
  /// </summary>
  [TestMethod]
  public async Task DeleteMerchantObject_NullParentCompanyIdentifier_ThrowsMerchantFoundationValidationException()
  {
    var broker = new Mock<IDatabaseBroker>();
    MerchantStorageFoundationService service = new(
      broker.Object,
      NullLoggerFactory.Instance);

    await Assert.ThrowsExactlyAsync<MerchantFoundationServiceValidationException>(() =>
      service.DeleteMerchantObject(Guid.NewGuid(), null, CancellationToken.None)).ConfigureAwait(false);

    broker.Verify(
      item => item.DeleteMerchantAsync(It.IsAny<Guid>(), It.IsAny<Guid?>(), It.IsAny<CancellationToken>()),
      Times.Never);
  }
}
