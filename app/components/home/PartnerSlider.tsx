import { Edit, editing, useEditing } from '@/editing';
import type { Partner } from '@/content/types';
import { pick, type Locale } from '@/i18n/locale';
import { ui } from '@/i18n/ui';
import styles from './PartnerSlider.module.css';

function LogoList({
  partners,
  locale,
  hidden,
}: {
  partners: Partner[];
  locale: Locale;
  hidden?: boolean;
}) {
  const unique = new Set(partners.map((item) => item.id)).size;
  return (
    <ul className={styles.list} aria-hidden={hidden ? 'true' : undefined}>
      {partners.map((p, i) => {
        const logo = (
          <img
            src={p.logo}
            className={p.id === 'connecteve' ? styles.connecteve : undefined}
            alt={hidden ? '' : pick(p.name, locale)}
            width={p.width}
            height={p.height}
            loading="lazy"
          />
        );
        return (
          <li key={p.id + i}>
            {p.href ? (
              <a
                tabIndex={hidden || i >= unique ? -1 : undefined}
                href={p.href}
                target="_blank"
                rel="noopener noreferrer"
              >
                {logo}
              </a>
            ) : (
              logo
            )}
            {editing && <Edit entry="settings/partners" index={i} label="수정" />}
          </li>
        );
      })}
    </ul>
  );
}

export function PartnerSlider({ partners, locale }: { partners: Partner[]; locale: Locale }) {
  const interactive = useEditing();
  const copies = Math.max(2, Math.ceil(6 / Math.max(partners.length, 1)));
  const half = Array.from({ length: copies }, () => partners).flat();
  return (
    <section className={styles.section} aria-labelledby="partners-heading">
      <h2 id="partners-heading" className={styles.heading} lang="en">
        {ui('partners', locale)}
      </h2>
      {editing && <Edit entry="settings/partners" index={partners.length} label="협력기관 추가" />}
      {editing && interactive ? (
        <div className="studio-logos">
          <LogoList partners={partners} locale={locale} />
        </div>
      ) : (
        <div className={styles.viewport}>
          <div className={styles.track}>
            <LogoList partners={half} locale={locale} />
            <LogoList partners={half} locale={locale} hidden />
          </div>
        </div>
      )}
    </section>
  );
}
