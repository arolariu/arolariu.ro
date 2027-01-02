namespace arolariu.Backend.Domain.Invoices.Brokers.GenerativeAnalysisBroker;

/// <summary>
/// Represents non-sensitive token usage metadata captured for a generative AI response.
/// </summary>
/// <param name="InputTokenCount">The number of tokens consumed by the request input, if reported.</param>
/// <param name="OutputTokenCount">The number of tokens produced in the response output, if reported.</param>
/// <param name="TotalTokenCount">The total number of tokens attributed to the request/response pair, if reported.</param>
public sealed record GenerativeUsage(long? InputTokenCount, long? OutputTokenCount, long? TotalTokenCount);
