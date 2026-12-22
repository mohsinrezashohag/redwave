/**
 * Footer — design-system §6.6. Minimal app footer: product name, version, support link. Not a marketing
 * footer. Tokens only. 2026-12-23: the environment name and build commit are no longer shown (nothing
 * technical on screen); the commit stays on <html data-build> (main.tsx) for whoever checks a deploy.
 */
import styles from './Footer.module.css';

export function Footer() {
  return (
    <footer className={styles.footer}>
      <span>Redwave ERP / HRM</span>
      <span className={styles.sep}>·</span>
      <span className="mono">v0.1.0</span>
      <a className={styles.support} href="mailto:support@redwave.local">
        Support
      </a>
    </footer>
  );
}
