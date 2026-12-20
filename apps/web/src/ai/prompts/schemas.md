type Event =
| { "t": "meta", "schemaVersion": 1, "confidence": "low" | "medium" | "high", "assumptions": string[] }
| StepEvent
| { "t": "cross", "inconsistencies": Finding[], "risks": Finding[], "unclear": string[] }
| { "t": "overall", "summary": string, "strengths": string[], "priorities": { "stepId": string, "title": string, "why": string }[] }
| { "t": "end" }

StepEvent = {
"t": "step", "stepId": string,
"coverage": "none" | "partial" | "full",
"summary": string, // 2 to 3 sentences
"criteria": { "id": string, "score": 0 | 1 | 2 | 3 | 4, "evidence": string }[],
"didWell": { "text": string, "targets"?: string[] }[],
"gaps": Finding[],
"suggestions": Suggestion[],
"followUps": string[] // likely interviewer questions
}
Finding = { "id": string, "severity": "critical" | "major" | "minor" | "nit", "title": string, "detail": string, "targets"?: string[] }
Suggestion = { "id": string, "priority": 1 | 2 | 3, "kind": "add" | "change" | "remove" | "clarify" | "discuss",
"title": string, "why": string, "how": string, "tradeoffs"?: string, "targets"?: string[] }

"targets" hold ids from the board (n1, e1, z1, a1). Do not give step scores, an overall score or a status: the app works those out.
