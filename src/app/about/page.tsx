import type { Metadata } from "next";
import Image from "@/components/AppImage";
import Link from "next/link";
import { landingPosters, type LandingPoster } from "@/components/home/landing-data";
import { baseMetadata, canonical } from "@/lib/seo";
import styles from "./AboutPage.module.css";

export const metadata: Metadata = baseMetadata({
  title: "About Canisterr — Built by a Movie Lover, for Movie Lovers",
  description: "The story and thinking behind Canisterr, an independent cinema journal made for movie lovers.",
  alternates: { canonical: canonical("/about") },
});

const posters: LandingPoster[] = [
  landingPosters.parasite,
  landingPosters.breakingBad,
  landingPosters.laLaLand,
  landingPosters.strangerThings,
  landingPosters.interstellar,
  landingPosters.grandBudapest,
  landingPosters.darkKnight,
  landingPosters.everything,
];
const posterPositions = [styles.poster1, styles.poster2, styles.poster3, styles.poster4, styles.poster5, styles.poster6, styles.poster7, styles.poster8];

function Poster({ poster, index }: { poster: LandingPoster; index: number }) {
  return <figure className={`${styles.poster} ${posterPositions[index] || ""}`}>
    <div className={styles.posterArt}>
      <Image src={poster.url} alt={`${poster.title} poster`} fill sizes="(max-width: 700px) 24vw, (max-width: 1100px) 18vw, 12vw" />
    </div>
  </figure>;
}

export default function AboutPage() {
  return <main className={styles.page}>
    <header className={styles.header}>
      <Link href="/" className={styles.wordmark} aria-label="Canisterr landing page">
        <Image src="/logo-ui.webp" alt="" width={38} height={38} />
        <span>canisterr<span className={styles.period}>.</span></span>
      </Link>
      <nav aria-label="About page navigation">
        <Link href="/">Home</Link>
        <Link href="/#films">Films</Link>
        <Link href="/#series">Series</Link>
      </nav>
      <Link href="/auth/signup" className={styles.join}>Join Canisterr <span>↗</span></Link>
    </header>

    <section className={styles.hero} aria-labelledby="about-title">
      <div className={styles.heroCopy}>
        <h1 id="about-title">Built by a movie lover, <em>for movie lovers.</em></h1>
        <p className={styles.heroIntro}>A little corner of the internet for the films that stay with us, the stories that surprise us, and the joy of finding something new.</p>
        <Link href="#the-idea" className={styles.scrollLink}>Read our story <span>↓</span></Link>
      </div>
      <div className={styles.posterWall} aria-label="A selection of film and television posters">
        {posters.map((poster, index) => <Poster key={poster.title} poster={poster} index={index} />)}
      </div>
    </section>

    <section className={styles.question} id="the-idea">
      <p className={styles.eyebrow}><span /> The idea behind Canisterr</p>
      <div className={styles.questionGrid}>
        <h2>When did we stop being movie lovers and start becoming movie critics?</h2>
        <div className={styles.copy}>
          <p>Somewhere between numerical ratings, online debates, box-office comparisons, and endless discussions about what makes a film objectively good or bad, we started forgetting why we fell in love with cinema in the first place.</p>
          <p>The excitement of discovering a new film. The characters that stayed with us. The stories that changed our perspectives. The comfort of returning to a favourite movie, even when the rest of the world didn&apos;t particularly like it.</p>
          <p>Cinema is personal. A film doesn&apos;t have to be a masterpiece to mean something to you.</p>
          <p className={styles.orangeLine}>That&apos;s the idea behind Canisterr.</p>
        </div>
      </div>
    </section>

    <section className={styles.scoreSection}>
      <div className={styles.scoreCard}>
        <p className={styles.eyebrowDark}>A reminder for all of us</p>
        <p className={styles.scoreWords}>A film can be<br /><em>yours</em> without being<br />everyone&apos;s favourite.</p>
        <div className={styles.scoreMarks} aria-hidden="true"><span>01</span><i /><span>02</span><i /><span>03</span></div>
      </div>
      <div className={styles.scoreCopy}>
        <p className={styles.eyebrow}><span /> Cinema is an experience, not a score</p>
        <h2>Curiosity over criticism.<br /><em>Enjoyment over numbers.</em></h2>
        <p>Canisterr isn&apos;t about proving how much you know about cinema or establishing whose taste is better. It&apos;s about celebrating your individual relationship with movies and television.</p>
        <p>I wanted to create a space where people could document their cinematic journeys, discover unfamiliar stories, understand their viewing habits, and connect with others without feeling pressured to have the perfect opinion.</p>
        <p>A space where curiosity matters more than criticism, and enjoyment matters more than numbers.</p>
      </div>
    </section>

    <section className={styles.personSection}>
      <div className={styles.personCopy}>
        <p className={styles.eyebrow}><span /> The person behind Canisterr</p>
        <h2>There is no large development team, corporate studio, or production company behind Canisterr.</h2>
        <p className={styles.justMe}>It&apos;s just me.</p>
        <p>An independent movie enthusiast who wanted to build something that reflected the way I personally experience cinema.</p>
        <p>From designing the interfaces and writing the code to experimenting with features, fixing bugs, and curating collections, Canisterr is an independently built passion project.</p>
        <p>It is constantly evolving, sometimes imperfect, and always a work in progress. But every part of it comes from a genuine love for movies, storytelling, technology, and design.</p>
      </div>
    </section>

    <section className={styles.closing}>
      <p className={styles.eyebrow}><span /> More than a platform</p>
      <h2>Make cinema<br /><em>personal again.</em></h2>
      <div className={styles.closingGrid}>
        <p>My vision for Canisterr is to create a little corner of the internet where cinema feels personal again. Somewhere to remember what you&apos;ve watched, discover what you&apos;ve missed, celebrate what you love, and explore the stories that exist beyond your usual world.</p>
        <p>You don&apos;t need to be a film expert, a critic, or a dedicated cinephile to belong here.<br /><strong>You just need to love a good story.</strong></p>
      </div>
      <p className={styles.manifesto}>Less criticism. More curiosity. More cinema.</p>
      <div className={styles.welcome}>
        <span>Independently built. Made with passion.</span>
        <Link href="/auth/signup">Welcome to Canisterr <b>↗</b></Link>
      </div>
    </section>

    <footer className={styles.footer}>
      <Link href="/" className={styles.footerMark}>canisterr<span>.</span></Link>
      <p>This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
      <nav aria-label="Footer links"><Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link><Link href="/credits">Credits</Link><a href="mailto:support@canisterr.com">Contact</a></nav>
    </footer>
  </main>;
}
