import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { type Box, boxIn } from './box';
import { loadReader } from './reader';

/** What ends it until it is tried again. */
export type Fail = 'refused' | 'none' | 'busy' | 'notLoaded';
/** What there is to say; nothing at first, or a quick start flashes words that go at once. */
export type At =
  'quiet' | 'asking' | 'starting' | 'on' | 'loading' | 'nothing' | 'notProduct' | Fail;

const QUIET = 1000;
/** Between two pictures that are read. */
const PAUSE = 120;
/** How long nothing is read before it is said. */
const PATIENCE = 5000;
/** What is said of a wrong code stays so long after it, or it would flicker as the hand moves. */
const LINGERS = 2000;

const failOf = (error: unknown): Fail => {
  const name = error instanceof DOMException && error.name;
  return name === 'NotAllowedError' ? 'refused' : name === 'NotFoundError' ? 'none' : 'busy';
};

/** The camera from the moment it is on until a product's code is read, it fails or it is closed. It is
 *  off after each of these [Forms and organising, Reading a barcode with the camera]. */
export function useCamera(isOn: boolean, onRead: (code: string) => void) {
  const video = useRef<HTMLVideoElement>(null);
  const [turn, setTurn] = useState(0);
  const [at, setAt] = useState<At>('quiet');
  const [picture, setPicture] = useState<{ stream: MediaStream; isMirrored: boolean }>();
  const [read, setRead] = useState<{ code: string; box: Box }>();
  const take = useEffectEvent(onRead);

  useEffect(() => {
    if (!isOn) return;
    let isOver = false;
    let stream: MediaStream | undefined;
    let soon: ReturnType<typeof setTimeout> | undefined;
    let since = 0;
    const restart = () => {
      since = Date.now();
    };
    document.addEventListener('visibilitychange', restart);
    const end = () => {
      isOver = true;
      clearTimeout(soon);
      document.removeEventListener('visibilitychange', restart);
      stream?.getTracks().forEach((track) => track.stop());
    };
    const say = (next: At, after = 0) => {
      clearTimeout(soon);
      if (after > 0) soon = setTimeout(() => setAt(next), after);
      else setAt(next);
    };
    const fail = (why: Fail) => {
      if (isOver) return;
      end();
      setPicture(undefined);
      setAt(why);
    };

    /** Whether the browser is going to ask; not every one tells. */
    async function foretell() {
      const state = await navigator.permissions
        ?.query({ name: 'camera' })
        .then((permission) => permission.state)
        .catch(() => undefined);
      if (isOver || stream) return;
      if (state === 'prompt') say('asking');
      if (state === 'granted') say('starting', QUIET);
    }

    async function start() {
      // A page without https is given none.
      if (!navigator.mediaDevices) return fail('none');
      say('asking', QUIET);
      void foretell();
      const loading = loadReader().catch(() => fail('notLoaded'));
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
        });
      } catch (error) {
        return fail(failOf(error));
      }
      // Allowed after it was closed, it would stay on with nothing on the screen.
      if (isOver) return end();
      const track = stream.getVideoTracks()[0]!;
      track.addEventListener('ended', () => fail('busy'));
      const isMirrored = track.getSettings().facingMode !== 'environment';
      setPicture({ stream, isMirrored });
      setAt('on');
      say('loading', QUIET);
      const reader = await loading;
      if (isOver || !reader) return;
      say('on');

      restart();
      let last: string | undefined;
      let otherAt = 0;
      while (!isOver) {
        const element = video.current;
        if (element && document.visibilityState === 'visible') {
          // One picture that fails, as when memory is short, is not the end of it.
          const seen = await reader.readVideo(element).catch(() => undefined);
          if (isOver) return;
          // A wrong one can pass its check digit, though not twice running.
          if (seen?.code !== undefined && seen.code === last) {
            element.pause();
            end();
            const { videoWidth: width, videoHeight: height } = element;
            setRead({ code: seen.code, box: boxIn({ width, height }, seen.corners, isMirrored) });
            return take(seen.code);
          }
          last = seen?.code;
          const now = Date.now();
          if (seen && seen.code === undefined) {
            otherAt = now;
            setAt('notProduct');
          } else if (now - otherAt < LINGERS) since = now;
          else setAt(now - since < PATIENCE ? 'on' : 'nothing');
        }
        await new Promise((resolve) => setTimeout(resolve, PAUSE));
      }
    }
    void start();
    return end;
  }, [isOn, turn]);

  const show = useCallback(
    (element: HTMLVideoElement | null) => {
      video.current = element;
      if (element && picture) element.srcObject = picture.stream;
    },
    [picture],
  );
  const again = () => {
    setAt('quiet');
    setTurn((last) => last + 1);
  };
  return { at, picture, show, read, again };
}
