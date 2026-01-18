import { NextResponse } from "next/server";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const text = String(body?.text ?? "");
    const n_terms = Number(body?.n_terms ?? body?.nTerms ?? 15);

    const r = await fetch("http://127.0.0.1:8000/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, n_terms }),
    });

    if (!r.ok) {
      const detail = await r.text().catch(() => "");
      return NextResponse.json(
        { error: `Python backend failed: ${r.status}`, detail },
        { status: 500 }
      );
    }

    const data = await r.json();
    return NextResponse.json(data);
  } catch (e: any) {
    return NextResponse.json(
      { error: "Route error", detail: String(e?.message ?? e) },
      { status: 500 }
    );
  }
}
