"use client";

/** Last resort: the root layout itself failed, so no shared styles are available. */
export default function GlobalError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <html lang="en-IN">
      <body style={{ fontFamily: "system-ui, sans-serif", textAlign: "center", padding: "4rem 1.5rem" }}>
        <h1>Tap &amp; Toggle didn&apos;t load</h1>
        <p>Check your internet and try again.</p>
        <button onClick={() => retry()} style={{ padding: "0.75rem 1.5rem", fontSize: "1rem" }}>Try again</button>
      </body>
    </html>
  );
}
