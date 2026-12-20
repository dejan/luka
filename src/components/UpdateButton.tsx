import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { restartToUpdate, useUpdateStatus } from '@/lib/updates';

/**
 * "Restart to update", at the right end of the top bar once a newer version has been
 * downloaded. Nothing shows before then, and nothing interrupts: the new version also
 * starts by itself the next time Luka does, where it could be put in place already.
 */
export function UpdateButton({ className }: { className?: string }) {
  const status = useUpdateStatus();
  const [error, setError] = useState<string | null>(null);
  if (status.state !== 'ready') return null;
  const about = error
    ? error
    : status.installed
      ? `Luka ${status.version} is installed. Restart to use it now, or it starts next time.`
      : `Luka ${status.version} is downloaded. Restart to install it.`;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="secondary"
          size="sm"
          className={className}
          onClick={() => {
            setError(null);
            restartToUpdate().catch((e) => setError(e instanceof Error ? e.message : String(e)));
          }}
        >
          <RefreshCw />
          Restart to update
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{about}</TooltipContent>
    </Tooltip>
  );
}
