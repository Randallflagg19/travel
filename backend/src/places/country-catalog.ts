import { createHash } from 'crypto';
import type { Sql } from 'postgres';

type Country = {
  code: string;
  country: string;
  label: string;
  codes: Set<string>;
  aliases: Set<string>;
};

// Keep the historical region mappings stable across Node/ICU upgrades.
export const legacyCountryCodes = new Map([
  ['AN', 'CW'],
  ['BU', 'MM'],
  ['CS', 'RS'],
  ['CT', 'KI'],
  ['DD', 'DE'],
  ['DY', 'BJ'],
  ['FQ', 'AQ'],
  ['FX', 'FR'],
  ['HV', 'BF'],
  ['JT', 'UM'],
  ['MI', 'UM'],
  ['NH', 'VU'],
  ['NQ', 'AQ'],
  ['NT', 'SA'],
  ['PC', 'FM'],
  ['PU', 'UM'],
  ['PZ', 'PA'],
  ['QU', 'EU'],
  ['RH', 'ZW'],
  ['SU', 'RU'],
  ['TP', 'TL'],
  ['UK', 'GB'],
  ['VD', 'VN'],
  ['WK', 'UM'],
  ['YD', 'YE'],
  ['YU', 'RS'],
  ['ZR', 'CD'],
]);

const countries = new Map<string, Country>();
const names = new Map<string, Country>();
const english = new Intl.DisplayNames('en', {
  type: 'region',
  fallback: 'none',
});
const russian = new Intl.DisplayNames('ru', {
  type: 'region',
  fallback: 'none',
});
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

for (const first of alphabet) {
  for (const second of alphabet) {
    const code = first + second;
    if (legacyCountryCodes.has(code)) continue;
    const country = english.of(code);
    const label = russian.of(code);
    if (!country || !label) continue;
    const entry = {
      code,
      country,
      label,
      codes: new Set([code]),
      aliases: new Set([country, label, code]),
    };
    countries.set(code, entry);
    for (const name of entry.aliases) names.set(name.toLowerCase(), entry);
  }
}

for (const [legacy, code] of legacyCountryCodes) {
  const entry = countries.get(code);
  if (!entry) continue;
  entry.codes.add(legacy);
  for (const alias of [legacy, english.of(legacy), russian.of(legacy)]) {
    if (!alias) continue;
    const key = alias.toLowerCase();
    const existing = names.get(key);
    if (existing && existing !== entry) continue;
    names.set(key, entry);
    entry.aliases.add(alias);
  }
}

export function countryByName(name: string) {
  return names.get(name.trim().toLowerCase());
}

export function journalCountryKey(name: string) {
  return (
    countryByName(name)?.code ??
    `country-${createHash('sha256').update(name.trim().toLowerCase()).digest('hex').slice(0, 16)}`
  );
}

export function countryAliases(name: string) {
  const entry = countryByName(name);
  if (!entry) return [];
  return [
    ...new Set(
      [...entry.aliases].flatMap((alias) => [alias, alias.toLowerCase()]),
    ),
  ];
}

export function countryFolderKeys(name: string) {
  const entry = countryByName(name);
  return entry ? [...entry.codes] : [journalCountryKey(name)];
}

// Match the original stored values with the same Unicode rules as the journal,
// including on databases whose default collation only folds ASCII.
export async function journalCountryValues(
  sql: Sql,
  country: string,
  scope: { authorId?: string; albums?: boolean; openSessions?: boolean },
) {
  const authorId = scope.authorId ?? null;
  const rows = await sql<{ country: string | null }[]>`
    SELECT country FROM posts
    WHERE (${authorId}::uuid IS NULL OR user_id = ${authorId}::uuid)
    UNION
    SELECT country FROM albums
    WHERE ${scope.albums ?? false}::boolean AND user_id = ${authorId}::uuid
    UNION
    SELECT country FROM media_sessions
    WHERE ${scope.openSessions ?? false}::boolean AND user_id = ${authorId}::uuid
      AND album_id IS NULL AND state = 'OPEN'
  `;
  const key = journalCountryKey(country);
  return rows
    .map((row) => row.country)
    .filter(
      (value): value is string =>
        value !== null &&
        value.trim() !== '' &&
        journalCountryKey(value) === key,
    );
}
