import { PillButton } from '@/components/ui/PillButton';

import { settings } from '@/documents';
import { Edit, editing } from '@/editing';
import { Fragment } from 'react';
import styles from './Hero.module.css';
const hero = settings('hero');
function lines(text: string) {
  return text.split('\n').map((line, i) => (
    <Fragment key={i}>
      {i > 0 && (
        <>
          {' '}
          <br />
        </>
      )}
      {line}
    </Fragment>
  ));
}

export function Hero() {
  return (
    <section className={styles.hero} aria-labelledby="hero-heading">
      <img
        className={styles.photo}
        src={hero.photo}
        alt=""
        width={2880}
        height={1440}
        fetchPriority="high"
      />
      <div className={styles.scrim} aria-hidden="true" />
      <div className={`container ${styles.content}`}>
        {editing && <Edit entry="settings/hero" label="히어로 수정" />}
        <h1 id="hero-heading" className={styles.title} lang="en">
          {lines(hero.title)}
        </h1>
        <p className={styles.affiliation} lang="en">
          {lines(hero.affiliation)}
        </p>
        <div className={styles.action} lang="en">
          <PillButton to="#join" variant="tonal">
            {hero.button}
          </PillButton>
        </div>
      </div>
    </section>
  );
}
