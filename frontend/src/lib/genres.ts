/** The ten GTZAN genres the model was trained on. Alphabetical, so the order is stable. */
export const GENRES = [
  "blues", "classical", "country", "disco", "hiphop",
  "jazz", "metal", "pop", "reggae", "rock",
] as const;

export type Genre = (typeof GENRES)[number];

const LABELS: Record<Genre, string> = {
  blues: "Blues", classical: "Classical", country: "Country", disco: "Disco", hiphop: "Hip-hop",
  jazz: "Jazz", metal: "Metal", pop: "Pop", reggae: "Reggae", rock: "Rock",
};

export const genreLabel = (g: string) => LABELS[g as Genre] ?? g;
export const isGenre = (g: string): g is Genre => (GENRES as readonly string[]).includes(g);
