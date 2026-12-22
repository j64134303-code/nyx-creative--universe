export function requestedIndependentSourceCount(query, parameters = {}) {
 const explicit = Number(parameters.requiredIndependentSources ?? parameters.minimumIndependentSources ?? parameters.minIndependentSources);
 if (Number.isFinite(explicit) && explicit > 0) return Math.max(1, Math.min(10, Math.floor(explicit)));
 const words = { one:1, two:2, three:3, four:4, five:5, six:6, seven:7, eight:8, nine:9, ten:10 };
 const match = String(query || "").match(/\b(?:at\s+least\s+)?(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:(?:independent|different)\s+)?(?:sources|publishers|domains)\b/i);
 if (!match) return 1;
 const parsed = Number(match[1]) || words[String(match[1]).toLowerCase()] || 1;
 return Math.max(1, Math.min(10, parsed));
}
