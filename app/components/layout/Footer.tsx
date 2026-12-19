import { site } from '@/config/site';
import type { Locale } from '@/i18n/locale';
import styles from './Footer.module.css';

export function Footer({ locale }: { locale: Locale }) {
  const addressLocale = locale === 'en' && site.addressOneLine.en ? 'en' : 'ko';
  return (
    <footer className={`container ${styles.footer}`}>
      <div className={styles.identity}>
        <span>
          {site.name} ({site.fullName})
        </span>
        <address lang={addressLocale}>{site.addressOneLine[addressLocale]}</address>
      </div>
      <small>© {site.name}. All rights reserved.</small>
    </footer>
  );
}
