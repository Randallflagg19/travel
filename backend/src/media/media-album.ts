import { countryByName, journalCountryKey } from '../places/country-catalog';

export type MediaAlbum = {
  id: string;
  title: string;
  country: string;
  cities: string[];
};

export function albumFolderParts(
  username: string,
  userId: string,
  country: string,
  title: string,
  environment: string,
) {
  const leaf = Array.from(
    title
      .normalize('NFC')
      .replace(/[?&#\\%<>+/\p{C}]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  )
    .slice(0, 80)
    .join('')
    .trim();
  return {
    ownerFolder: mediaOwnerFolder(username, userId, environment),
    countryCode: mediaCountryFolder(country),
    titleFolder: folderSegment(leaf, 'Альбом'),
  };
}

export function mediaCountryFolder(country: string) {
  return journalCountryKey(country);
}

export function mediaOwnerFolder(
  username: string,
  userId: string,
  environment: string,
) {
  const login = username.toLowerCase();
  const segment = folderSegment(
    login.replace(/[^a-z0-9._-]/g, '-').slice(0, 32),
    'author',
  );
  const owner = segment === login ? login : `${segment}~${userId}`;
  return environment === 'development' ? owner : `${owner}~${environment}`;
}

function folderSegment(value: string, fallback: string) {
  if (!value || value === '.' || value === '..') return fallback;
  // Cloudinary treats version-like path components as part of the delivery URL.
  return /^v\d/i.test(value) ? `_${value}` : value;
}

export function albumCountryLabel(country: string) {
  return countryByName(country)?.label ?? country;
}
