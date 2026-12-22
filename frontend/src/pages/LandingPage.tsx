import { Link } from "react-router";
import { ButtonLink } from "@/components/ui";
import { DemoBanner, Wordmark } from "@/components/AppShell";
import { SliceStrip } from "@/components/SliceStrip";
import { GENRES, genreLabel, type Genre } from "@/lib/genres";
import { useAuth } from "@/features/auth/AuthProvider";

// Illustration of the output format for a 30-second clip. Not a real result.
const EXAMPLE: Genre[] = ["rock", "rock", "metal", "rock", "rock", "blues", "rock", "rock", "metal", "rock"];
const exampleSegments = EXAMPLE.map((genre, index) => ({
  index,
  genre,
  startSec: index * 3,
  endSec: index * 3 + 3,
  confidence: [0.61, 0.58, 0.44, 0.67, 0.72, 0.39, 0.63, 0.55, 0.47, 0.69][index]!,
}));

const steps = [
  { title: "Upload a clip", body: "WAV, MP3, FLAC or OGG, at least 3 seconds long." },
  { title: "It's cut into 3-second slices", body: "The same slice length the model was trained on." },
  { title: "Each slice is measured", body: "58 sound features per slice: timbre (MFCCs), brightness, rhythm, loudness and harmony." },
  { title: "The slices vote", body: "A model trained on 1,000 labelled clips classifies every slice. The genre with the most support across slices becomes the tag." },
];

export function LandingPage() {
  const { state } = useAuth();
  const signedIn = state.status === "signedIn";

  return (
    <div className="min-h-dvh">
      <DemoBanner />
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-5 sm:px-6">
        <Wordmark />
        <nav aria-label="Account" className="flex items-center gap-2">
          {signedIn ? (
            <ButtonLink to="/dashboard">Open dashboard</ButtonLink>
          ) : (
            <>
              <ButtonLink to="/login" variant="ghost">Log in</ButtonLink>
              <ButtonLink to="/register">Create account</ButtonLink>
            </>
          )}
        </nav>
      </header>

      <main>
        <section className="mx-auto max-w-6xl px-4 pt-8 pb-16 sm:px-6 sm:pt-12">
          <h1 className="type-display max-w-[19ch] text-4xl sm:text-5xl lg:text-[4.25rem]">
            Find out which genre your track sounds like.
          </h1>
          <p className="mt-5 max-w-[56ch] text-lg text-graphite">
            Upload a clip. TuneTag cuts it into 3-second slices, classifies each one, and shows you where they agree and
            where they don't.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <ButtonLink to={signedIn ? "/analyze" : "/register"} className="px-6 py-3 text-base">
              Analyze a track
            </ButtonLink>
          </div>

          <div className="mt-12 rounded-[var(--radius-panel)] bg-panel p-5 sm:p-8">
            <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
              <p className="type-heading text-xl">Rock</p>
              <p className="text-sm text-graphite">Example output for a 30-second clip</p>
            </div>
            <SliceStrip
              segments={exampleSegments}
              winner="rock"
              durationSec={30}
              size="hero"
              reveal
              caption="7 of 10 slices were classified as Rock. Hover a slice to see its time range and score."
            />
          </div>
        </section>

        <section className="border-t border-rule">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[1fr_2fr]">
            <h2 className="type-heading text-2xl sm:text-3xl">How a track gets its tag</h2>
            <ol className="grid gap-8 sm:grid-cols-2">
              {steps.map((s, i) => (
                <li key={s.title} className="grid grid-cols-[2.5rem_1fr] gap-x-3">
                  <span className="type-display text-2xl text-label tabular" aria-hidden>
                    {i + 1}
                  </span>
                  <div>
                    <h3 className="font-semibold">{s.title}</h3>
                    <p className="mt-1 max-w-[42ch] text-graphite">{s.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="border-t border-rule">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[1fr_2fr]">
            <h2 className="type-heading text-2xl sm:text-3xl">What the tag can and can't tell you</h2>
            <div className="grid gap-8 sm:grid-cols-2">
              <div>
                <h3 className="font-semibold">It only knows ten genres</h3>
                <p className="mt-1 text-graphite">
                  Every track gets one of these, even if it belongs to none of them:
                </p>
                <ul className="mt-3 flex flex-wrap gap-1.5">
                  {GENRES.map((g) => (
                    <li key={g} className="rounded-[var(--radius-control)] bg-quiet px-2.5 py-1 text-sm">
                      {genreLabel(g)}
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <h3 className="font-semibold">Confidence is a score, not a guarantee</h3>
                <p className="mt-1 max-w-[42ch] text-graphite">
                  The model tagged 84% of test clips correctly, and 92% of those it scored 55% or higher. The scores
                  haven't been calibrated, so don't read 64% as "64% likely".
                </p>
              </div>
              <div className="sm:col-span-2">
                <h3 className="font-semibold">It learned from a small, older dataset</h3>
                <p className="mt-1 max-w-[64ch] text-graphite">
                  The model was trained and tested on GTZAN: 1,000 thirty-second clips collected around 2000. Recent production styles
                  and anything outside Western popular music are often tagged poorly.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-rule">
        <div className="mx-auto flex max-w-6xl flex-wrap justify-between gap-4 px-4 py-8 text-sm text-graphite sm:px-6">
          <span>TuneTag, a music genre classification project.</span>
          <Link to={signedIn ? "/dashboard" : "/login"} className="underline decoration-rule underline-offset-4 hover:text-ink">
            {signedIn ? "Go to your dashboard" : "Log in"}
          </Link>
        </div>
      </footer>
    </div>
  );
}
