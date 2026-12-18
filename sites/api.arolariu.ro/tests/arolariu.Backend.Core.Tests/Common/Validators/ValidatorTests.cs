namespace arolariu.Backend.Core.Tests.Common.Validators;

using System;

using arolariu.Backend.Common.Validators;

using Microsoft.VisualStudio.TestTools.UnitTesting;

/// <summary>
/// Tests validation exception construction through the shared validator.
/// </summary>
[TestClass]
public sealed class ValidatorTests
{
  /// <summary>
  /// Verifies public message constructors remain supported.
  /// </summary>
  [TestMethod]
  public void ValidateAndThrow_PublicMessageConstructor_ThrowsRequestedException()
  {
    const string expectedMessage = "Public validation failure.";

    var exception = Assert.ThrowsExactly<PublicMessageException>(() =>
      Validator.ValidateAndThrow<string, PublicMessageException>(
        "invalid",
        static _ => false,
        expectedMessage));

    Assert.AreEqual(expectedMessage, exception.Message);
  }

  /// <summary>
  /// Verifies repository-style protected message constructors are invoked.
  /// </summary>
  [TestMethod]
  public void ValidateAndThrow_ProtectedMessageConstructor_ThrowsRequestedException()
  {
    const string expectedMessage = "Protected validation failure.";

    var exception = Assert.ThrowsExactly<ProtectedMessageException>(() =>
      Validator.ValidateAndThrow<string, ProtectedMessageException>(
        "invalid",
        static _ => false,
        expectedMessage));

    Assert.AreEqual(expectedMessage, exception.Message);
  }
}

/// <summary>
/// Test exception exposing a public message constructor.
/// </summary>
public class PublicMessageException : Exception
{
  /// <summary>
  /// Initializes an empty test exception.
  /// </summary>
  public PublicMessageException()
  {
  }

  /// <summary>
  /// Initializes a test exception with a message.
  /// </summary>
  public PublicMessageException(string message)
    : base(message)
  {
  }

  /// <summary>
  /// Initializes a test exception with a message and inner exception.
  /// </summary>
  public PublicMessageException(string message, Exception innerException)
    : base(message, innerException)
  {
  }
}

/// <summary>
/// Test exception exposing a protected message constructor.
/// </summary>
public class ProtectedMessageException : Exception
{
  /// <summary>
  /// Initializes an empty test exception.
  /// </summary>
  public ProtectedMessageException()
  {
  }

  /// <summary>
  /// Initializes a test exception with a message.
  /// </summary>
  protected ProtectedMessageException(string message)
    : base(message)
  {
  }

  /// <summary>
  /// Initializes a test exception with a message and inner exception.
  /// </summary>
  public ProtectedMessageException(string message, Exception innerException)
    : base(message, innerException)
  {
  }
}
