import { useLanguage, useT } from '../../../lib/i18n/core';
import { isRtlLanguage } from '../../../lib/i18n/languages';
import { Button } from '../../../components/ui/Button';
import { SignupScan1Scene } from '../../../components/illustrations/generated/SignupScan1Scene';
import { SignupScan2Scene } from '../../../components/illustrations/generated/SignupScan2Scene';
import { SignupScan2RtlScene } from '../../../components/illustrations/generated/SignupScan2RtlScene';
import { SignupScan3Scene } from '../../../components/illustrations/generated/SignupScan3Scene';
import { SignupScan3RtlScene } from '../../../components/illustrations/generated/SignupScan3RtlScene';
import { SCAN_STAGES, sceneVariantOf, type PathStage } from './signupPath';

type ScanStage = Extract<PathStage, `scan${number}`>;

/** MUT-788, screens 6–8: the private path's receipt tour. Scene 2 and 3 take the `-rtl` drawing in Arabic and Hebrew. */
export function SignupScanTour({ stage, onNext, onScan }: { stage: ScanStage; onNext: () => void; onScan: () => void }) {
  const t = useT();
  const { language } = useLanguage();
  const { scene, rtl } = sceneVariantOf(stage, isRtlLanguage(language));
  const last = stage === 'scan3';
  return (
    <section className="hp-card hp-signin-card hp-signup-scan" aria-labelledby="signup-scan-title">
      <div className="hp-signup-scene" data-scene={scene} data-dir={rtl ? 'rtl' : 'ltr'}>
        <SceneFor stage={stage} rtl={rtl} />
      </div>
      <h1 id="signup-scan-title">{t(`hosted.signup.${stage}.title`)}</h1>
      {last && <p className="hp-signup-count">{t('hosted.signup.scan3.count')}</p>}
      <div className="hp-signup-dots" aria-hidden="true">
        {SCAN_STAGES.map((item) => (
          <span key={item} className="hp-signup-dot" data-step-dot data-active={String(item === stage)} />
        ))}
      </div>
      {last ? (
        <Button variant="primary" className="hp-block" onClick={onScan}>
          {t('hosted.signup.scan.cta')}
        </Button>
      ) : (
        <Button variant="primary" className="hp-block" onClick={onNext}>
          {t('hosted.signup.scan.next')}
        </Button>
      )}
    </section>
  );
}

function SceneFor({ stage, rtl }: { stage: ScanStage; rtl: boolean }) {
  if (stage === 'scan1') return <SignupScan1Scene />;
  if (stage === 'scan2') return rtl ? <SignupScan2RtlScene /> : <SignupScan2Scene />;
  return rtl ? <SignupScan3RtlScene /> : <SignupScan3Scene />;
}
