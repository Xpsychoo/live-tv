const BASE = "https://iptv-org.github.io/iptv";

export type Preset = { label: string; url: string; section: string };

export const PRESETS: Preset[] = [
  { section: "Everything", label: "All channels (worldwide)", url: `${BASE}/index.m3u` },

  { section: "Countries", label: "India", url: `${BASE}/countries/in.m3u` },
  { section: "Countries", label: "United States", url: `${BASE}/countries/us.m3u` },
  { section: "Countries", label: "United Kingdom", url: `${BASE}/countries/uk.m3u` },
  { section: "Countries", label: "Canada", url: `${BASE}/countries/ca.m3u` },
  { section: "Countries", label: "Australia", url: `${BASE}/countries/au.m3u` },
  { section: "Countries", label: "Pakistan", url: `${BASE}/countries/pk.m3u` },
  { section: "Countries", label: "Bangladesh", url: `${BASE}/countries/bd.m3u` },
  { section: "Countries", label: "UAE", url: `${BASE}/countries/ae.m3u` },

  { section: "Categories", label: "News", url: `${BASE}/categories/news.m3u` },
  { section: "Categories", label: "Sports", url: `${BASE}/categories/sports.m3u` },
  { section: "Categories", label: "Movies", url: `${BASE}/categories/movies.m3u` },
  { section: "Categories", label: "Music", url: `${BASE}/categories/music.m3u` },
  { section: "Categories", label: "Kids", url: `${BASE}/categories/kids.m3u` },
  { section: "Categories", label: "Entertainment", url: `${BASE}/categories/entertainment.m3u` },
  { section: "Categories", label: "Documentary", url: `${BASE}/categories/documentary.m3u` },

  { section: "Languages", label: "Hindi", url: `${BASE}/languages/hin.m3u` },
  { section: "Languages", label: "English", url: `${BASE}/languages/eng.m3u` },
  { section: "Languages", label: "Tamil", url: `${BASE}/languages/tam.m3u` },
  { section: "Languages", label: "Telugu", url: `${BASE}/languages/tel.m3u` },
  { section: "Languages", label: "Bengali", url: `${BASE}/languages/ben.m3u` },
  { section: "Languages", label: "Punjabi", url: `${BASE}/languages/pan.m3u` },
];

export const DEFAULT_PLAYLIST = `${BASE}/countries/in.m3u`;
