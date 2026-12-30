import { homeFile } from '@renuix/core';
import { useQueryClient } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useState } from 'react';
import { today } from '../format';
import { ApiError } from '../home/api';
import { readMyHome } from '../home/use-home';
import { useT } from '../i18n/use-t';
import { Button } from '../parts/button';
import { refusalOf } from '../parts/refusals';
import { ErrorLine } from '../parts/states';
import { useSignInAgain } from '../session';

/** Long enough for the browser to have read it, as FileSaver.js has it. */
const SAVED = 40_000;

function save(text: string, name: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), SAVED);
}

/** The whole home as one file, or none: never a part of it (R-PLAT-6). */
export function DataPage() {
  const { settings: words, refusal } = useT();
  const queryClient = useQueryClient();
  const signInAgain = useSignInAgain();
  const [isBusy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function download() {
    setBusy(true);
    setError(undefined);
    try {
      const file = homeFile(await readMyHome(queryClient), new Date().toISOString());
      if (!file) throw new ApiError('op.homeNotFound');
      save(JSON.stringify(file, null, 2), `Renuix ${file.home.name} ${today()}.json`);
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.key : 'op.invalid');
    }
    setBusy(false);
  }

  const { why, step } = refusalOf(error ?? '');
  return (
    <div className="flex flex-col items-start gap-12 rounded-card border border-hairline bg-card p-16">
      <p className="text-body text-muted">{words.holds}</p>
      <Button
        variant="secondary"
        icon={Download}
        label={words.download}
        busy={isBusy}
        onClick={() => void download()}
      />
      {error !== undefined && (
        <div className="fade-part">
          <ErrorLine
            lead={words.notMade}
            rest={refusal.why[why]}
            // The button over it is the other way on.
            step={step === 'signIn' ? refusal.step.signIn : undefined}
            onStep={signInAgain}
          />
        </div>
      )}
    </div>
  );
}
