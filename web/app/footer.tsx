import styles from "./footer.module.css";

export function Footer({ lines, notice }: { lines: string[]; notice: string }) {
  return (
    <footer className={styles.footer}>
      <ul>
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <a className={styles.glossary} href="/how">
        How this is computed
      </a>
      <a className={styles.glossary} href="/glossary">
        Glossary
      </a>
      <pre className={styles.notice}>{notice}</pre>
    </footer>
  );
}
