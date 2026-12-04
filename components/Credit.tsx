export const PORTFOLIO_URL = "https://ajaychoudhary.netlify.app/";
export const SUPPORT_URL = "https://buymeachai.in/kumarajay27";

/** "Crafted by Ajay Choudhary" footer linking to the portfolio, with a "Buy me a chai" button. */
export default function Credit({ className = "" }: { className?: string }) {
  return (
    <footer className={`credit ${className}`}>
      Crafted with <span className="credit-heart" aria-label="love">♥</span> by{" "}
      <a href={PORTFOLIO_URL} target="_blank" rel="noopener">
        Ajay Choudhary
      </a>
      <a className="chai" href={SUPPORT_URL} target="_blank" rel="noopener">
        <span aria-hidden="true">☕</span> Buy me a chai
      </a>
    </footer>
  );
}
