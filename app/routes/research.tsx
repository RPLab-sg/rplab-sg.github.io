import { useEffect, useMemo, useState } from 'react';
import { useLoaderData } from 'react-router';
import { SubPage } from '@/components/layout/SubPage';
import { ChipList } from '@/components/ui/Chip';
import { Media } from '@/components/ui/Media';
import { PhotoCarousel } from '@/components/ui/PhotoCarousel';
import { pick } from '@/i18n/locale';
import { ui } from '@/i18n/ui';
import { getResearchAxes } from '@/lib/content';
import { scrollToSection } from '@/lib/smoothScroll';
import { useRevealOnScroll } from '@/lib/useRevealOnScroll';
import { staticMeta, withLocale, type LoaderArgs } from '@/lib/route';
import styles from './research.module.css';

export async function loader({ request }: LoaderArgs) {
  return withLocale(request, { axes: await getResearchAxes() });
}

export const meta = staticMeta('Research');

function useActiveSection(ids: string[]): string | undefined {
  const [active, setActive] = useState(ids[0]);
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting);
        if (visible.length > 0) setActive(visible[0]!.target.id);
      },
      { rootMargin: '-30% 0px -60% 0px' },
    );
    for (const id of ids) {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [ids]);
  return active;
}

export default function ResearchPage() {
  const { locale, axes } = useLoaderData<typeof loader>();
  const ids = useMemo(() => axes.map((a) => a.id), [axes]);
  const active = useActiveSection(ids);
  const [roboticsPhotoIndex, setRoboticsPhotoIndex] = useState(0);
  useRevealOnScroll(locale);

  return (
    <SubPage title="Research">
      <div className={styles.layout}>
        <nav className={styles.sidebar} aria-label={ui('researchAxes', locale)}>
          <div className={styles.sidebarInner}>
            <p className={styles.sidebarLabel}>{ui('researchAxes', locale)}</p>
            <ol className={styles.sidebarList}>
              {axes.map((axis) => (
                <li key={axis.id}>
                  <a
                    href={`#${axis.id}`}
                    onClick={(e) => scrollToSection(e, axis.id)}
                    aria-current={active === axis.id ? 'true' : undefined}
                    className={active === axis.id ? styles.sidebarActive : undefined}
                  >
                    <span lang="en">{axis.title}</span>
                  </a>
                </li>
              ))}
            </ol>
          </div>
        </nav>

        <div className={styles.axes}>
          {axes.map((axis) => (
            <section
              key={axis.id}
              id={axis.id}
              className={styles.axis}
              data-reveal-children
              aria-labelledby={`${axis.id}-heading`}
            >
              <p className={styles.overline}>
                {ui('researchAxis', locale)} {axis.order}
              </p>
              <h2 id={`${axis.id}-heading`} className={styles.title} lang="en">
                {axis.title}
              </h2>
              <ChipList items={pick(axis.keywords, locale)} size="sm" />
              <figure className={styles.media}>
                {axis.images && axis.images.length > 1 ? (
                  <PhotoCarousel
                    images={axis.images}
                    locale={locale}
                    onIndexChange={axis.id === 'robotics' ? setRoboticsPhotoIndex : undefined}
                  />
                ) : (
                  <Media
                    image={axis.images?.[0] ?? axis.image}
                    locale={locale}
                    className={styles.photo}
                  />
                )}
                {axis.id === 'robotics' && roboticsPhotoIndex === 1 && (
                  <figcaption className={styles.mediaCaption}>
                    <a
                      href="https://www.lg.co.kr/media/release/9888"
                      target="_blank"
                      rel="noopener noreferrer"
                      lang="ko"
                    >
                      LG전자, 'LG 클로이 로봇’ 개발자 ‘오픈 이노베이션'
                    </a>
                  </figcaption>
                )}
              </figure>
              <div className={styles.body}>
                {pick(axis.body, locale).map((p, i) => (
                  <p key={i}>{p}</p>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </SubPage>
  );
}
