export const PORTFOLIO_URL = "https://ajaychoudhary.netlify.app/";

/** "Crafted by Ajay Choudhary" footer linking to the portfolio. */
export default function Credit({ className = "" }: { className?: string }) {
  return (
    <footer className={`credit ${className}`}>
      Crafted with <span className="credit-heart" aria-label="love">♥</span> by{" "}
      <a href={PORTFOLIO_URL} target="_blank" rel="noopener">
        Ajay Choudhary
      </a>
    </footer>
  );
}
