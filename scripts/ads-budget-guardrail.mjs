#!/usr/bin/env node
// Default to a read-only calculation. Only the existing owner API can record a report.
// Do not pass authentication on the command line, print request data or follow redirects.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { checkDate } from '../functions/lib/adsGuardrail.js';

export async function main(
  argv,
  read = readFileSync,
  now = new Date(),
  owner = process.env.RESUMORA_ADS_OWNER
) {
  const flags = new Map();
  for (let i = 0; i < argv.length; i++) {
    const name = argv[i];
    if (!['--apply', '--date', '--report'].includes(name) || flags.has(name))
      throw new Error('Invalid argument');
    const value = name === '--apply' ? true : argv[++i];
    if (!value || String(value).startsWith('--')) throw new Error('Missing value');
    flags.set(name, value);
  }
  const today = now.toISOString().slice(0, 10);
  const date = checkDate(flags.get('--date') ?? today);
  if (date !== today || !flags.get('--report') || !owner)
    throw new Error('Current report and owner authorization required');
  const report = JSON.parse(read(flags.get('--report'), 'utf8'));
  if (report?.date !== date) throw new Error('Wrong report date');
  const apply = flags.has('--apply');
  const response = await fetch('https://resumora.net/api/admin/ads-funding-mode', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(90000),
    headers: { 'Content-Type': 'application/json', 'X-Admin-Password': owner },
    body: JSON.stringify({ report, apply }),
  });
  if (!response.ok) throw new Error('Request failed');
  const result = await response.json();
  const d = result.decision;
  if (!result.ok || result.dryRun !== !apply || !d?.platforms?.whatsapp || d.date !== date)
    throw new Error('Unconfirmed report');
  const {
    fundingMode,
    netUsd,
    weeklyNetUsd,
    monthlyNetUsd,
    dailyCap,
    weeklyCap,
    monthlyCap,
    ceiling,
    lifetimeRemainingUsd,
    outstandingUsd,
    channels,
    metaRegions,
    platforms,
    credits,
    totalEffective,
    paused,
    pauseReasons,
    channelReasons,
    enforcement,
  } = d;
  console.log(
    JSON.stringify(
      {
        date,
        dryRun: !apply,
        fundingMode,
        netUsd,
        weeklyNetUsd,
        monthlyNetUsd,
        dailyCap,
        weeklyCap,
        monthlyCap,
        ceiling,
        lifetimeRemainingUsd,
        outstandingUsd,
        channels,
        metaRegions,
        platforms,
        credits,
        totalEffective,
        paused,
        pauseReasons,
        channelReasons,
        enforcement,
      },
      null,
      2
    )
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(() => {
    console.error(
      'Advertising report unconfirmed. Check the owner session and current USD report. Keep ads on hold.'
    );
    process.exitCode = 1;
  });
}
