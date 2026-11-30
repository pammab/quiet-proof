// Test mode (?mock=1): fictional answers in the shape each public API returns. No network.
export const SAMPLE = {
  gdelt: { articles: [
    { title: "Packaging designers turn to refillable labels (sample headline)", url: "https://news.example.com/refillable-labels", seendate: "20261122T091500Z", domain: "news.example.com" },
    { title: "Small studios share how they price brand identity work (sample headline)", url: "https://news.example.com/pricing-identity", seendate: "20261121T140000Z", domain: "news.example.com" },
    { title: "Freelancers and the new self-employed tax deduction rules (sample headline)", url: "https://news.example.org/se-tax", seendate: "20261120T080000Z", domain: "news.example.org" },
    { title: "City tourism boards hire illustrators for spring campaigns (sample headline)", url: "https://news.example.net/tourism-illustrators", seendate: "20261119T120000Z", domain: "news.example.net" },
  ] },
  fedreg: { results: [
    { title: "Recordkeeping for small business tax credits (sample notice, older)", html_url: "https://www.federalregister.gov/documents/sample-old", publication_date: "2024-06-10", abstract: "A sample notice from more than a year ago.", agencies: [{ name: "Internal Revenue Service" }] },
    { title: "Independent contractor status under the Fair Labor Standards Act (sample notice)", html_url: "https://www.federalregister.gov/documents/sample-1", publication_date: "2026-11-18", abstract: "A sample notice about how workers are classified as independent contractors.", agencies: [{ name: "Labor Department" }] },
  ] },
  hn: { hits: [
    { title: "Show HN: An open-source tool to check colour contrast in logos (sample)", url: "https://tools.example.dev/contrast", objectID: "1001", created_at: "2026-11-22T18:30:00Z" },
  ] },
};
