// Downloads the raw official files into data/raw (not in git). Usage: node scripts/fetch-data.mjs
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { BAAC, DEPARTEMENTS, YEARS, dvfUrl, rawDvf, rawBaac } from "./sources.mjs";

mkdirSync("data/raw", { recursive: true });
const jobs = [];
for (const year of YEARS) for (const dep of DEPARTEMENTS) jobs.push([dvfUrl(year, dep), rawDvf(year, dep)]);
for (const [name, url] of Object.entries(BAAC.files)) jobs.push([url, rawBaac(name)]);

for (const [url, file] of jobs) {
  if (existsSync(file)) continue;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  const body = Buffer.from(await res.arrayBuffer());
  writeFileSync(file, body);
  console.log(file, body.length);
}
