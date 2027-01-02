namespace arolariu.Backend.Domain.Invoices.DTOs.Responses;

using System;
using System.Diagnostics.CodeAnalysis;
using System.Text.Json.Serialization;

/// <summary>
/// Nested metadata DTO preserving 1:1 parity with the frontend ProductMetadata type.
/// </summary>
[Serializable]
[ExcludeFromCodeCoverage]
public readonly record struct ProductMetadataDto(
  [property: JsonPropertyName("isEdited")] bool IsEdited,
  [property: JsonPropertyName("isComplete")] bool IsComplete,
  [property: JsonPropertyName("isSoftDeleted")] bool IsSoftDeleted,
  [property: JsonPropertyName("confidence")] double Confidence);
