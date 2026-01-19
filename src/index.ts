/**
 * Welcome to Cloudflare Workers! This is your first worker.
 *
 * - Run `npm run dev` in your terminal to start a development server
 * - Open a browser tab at http://localhost:8787/ to see your worker in action
 * - Run `npm run deploy` to publish your worker
 *
 * Bind resources to your worker in `wrangler.jsonc`. After adding bindings, a type definition for the
 * `Env` object can be regenerated with `npm run cf-typegen`.
 *
 * Learn more at https://developers.cloudflare.com/workers/
 */

export default {
	async fetch(request: Request, env: any): Promise<Response> {
	  const url = new URL(request.url);
  
	  if (url.pathname === "/") {
		return new Response(
		  `Feedback Signal Hub ✅
  Try:
	/seed     -> insert mock feedback into D1
	/feedback -> list feedback from D1
	/analyze  -> use Workers AI to fill sentiment/theme
  `,
		  { headers: { "content-type": "text/plain; charset=utf-8" } }
		);
	  }
  
	  // Seed mock feedback into D1
	  if (url.pathname === "/seed") {
		const mock = [
		  { source: "GitHub", text: "Rate limiting docs are confusing; not sure which plan I need." },
		  { source: "Support", text: "Workers deploy failed, but the error message didn’t say what to fix." },
		  { source: "Discord", text: "D1 migrations feel hard to understand for beginners—need a single guided flow." },
		  { source: "X", text: "Love the speed of Workers! Setup was fast." },
		  { source: "Forum", text: "Hard to compare KV vs D1 vs R2 from the dashboard—when should I use each?" }
		];
  
		const now = new Date().toISOString();
  
		for (const item of mock) {
		  await env.feedback_db
			.prepare("INSERT INTO feedback (source, text, created_at) VALUES (?, ?, ?)")
			.bind(item.source, item.text, now)
			.run();
		}
  
		return new Response(JSON.stringify({ ok: true, inserted: mock.length }, null, 2), {
		  headers: { "content-type": "application/json; charset=utf-8" }
		});
	  }
  
	  // List feedback from D1
	  if (url.pathname === "/feedback") {
		const result = await env.feedback_db
		  .prepare("SELECT id, source, text, created_at, sentiment, theme FROM feedback ORDER BY id DESC")
		  .all();
  
		return new Response(JSON.stringify(result.results, null, 2), {
		  headers: { "content-type": "application/json; charset=utf-8" }
		});
	  }
  
	  // Analyze feedback with Workers AI and update sentiment/theme
	  if (url.pathname === "/analyze") {
		const { results } = await env.feedback_db
		  .prepare("SELECT id, text FROM feedback WHERE sentiment IS NULL OR theme IS NULL ORDER BY id DESC LIMIT 20")
		  .all();
  
		if (!results || results.length === 0) {
		  return new Response(JSON.stringify({ ok: true, updated: 0, message: "Nothing to analyze" }, null, 2), {
			headers: { "content-type": "application/json; charset=utf-8" }
		  });
		}
  
		let updated = 0;
  
		for (const row of results as any[]) {
		  const prompt = `Return ONLY valid JSON:
  {"sentiment":"positive|neutral|negative","theme":"2-4 words"}
  Feedback: "${row.text}"`;
  
		  const aiResult = await env.AI.run("@cf/meta/llama-3.1-8b-instruct", {
			messages: [{ role: "user", content: prompt }]
		  });
  
		  const raw = (aiResult as any).response ?? "";
		  let sentiment = "neutral";
		  let theme = "uncategorized";
  
		  try {
			const parsed = JSON.parse(raw);
			sentiment = parsed.sentiment ?? sentiment;
			theme = parsed.theme ?? theme;
		  } catch {}
  
		  await env.feedback_db
			.prepare("UPDATE feedback SET sentiment = ?, theme = ? WHERE id = ?")
			.bind(sentiment, theme, row.id)
			.run();
  
		  updated++;
		}
  
		return new Response(JSON.stringify({ ok: true, updated }, null, 2), {
		  headers: { "content-type": "application/json; charset=utf-8" }
		});
	  }
  
	  return new Response("Not found", { status: 404 });
	}
  };
  