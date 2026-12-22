import { boxesOf, sessionOf } from './remember';
import { ElementId, MessageKind, NO_BOX_MESSAGE, StorageKey } from './constants';
import { accessTokenOf, isSignedIn } from './extension-auth';
import { localValueOf } from './storage';

type Answer = { ok: true } | { ok: false; error: string };

function requiredElementOf<Element extends HTMLElement>({ id }: { id: ElementId }): Element {
  const element = document.getElementById(id);
  if (element === null) throw new Error(`Missing element ${id}`);
  return element as Element;
}

const signInButton = requiredElementOf<HTMLButtonElement>({ id: ElementId.SignIn });
const boxSelect = requiredElementOf<HTMLSelectElement>({ id: ElementId.Box });
const status = requiredElementOf<HTMLParagraphElement>({ id: ElementId.Status });

async function render(): Promise<void> {
  const signedIn = await isSignedIn();
  signInButton.hidden = signedIn;
  boxSelect.disabled = !signedIn;
  if (!signedIn) {
    status.textContent = 'Sign in to akasha';
    return;
  }
  await accessTokenOf();
  const boxes = await boxesOf({ session: await sessionOf() });
  const selected = await localValueOf<string>({ key: StorageKey.SelectedBoxSlug });
  boxSelect.replaceChildren(...boxes.map((box) => new Option(box.slug, box.slug, false, box.slug === selected)));
  status.textContent = selected === undefined ? NO_BOX_MESSAGE : `Remembering in ${selected}`;
}

signInButton.addEventListener('click', () => {
  status.textContent = 'Signing in';
  chrome.runtime.sendMessage({ kind: MessageKind.SignIn }).then((answer: Answer) => {
    if (!answer.ok) status.textContent = answer.error;
    render();
  });
});

boxSelect.addEventListener('change', () => {
  chrome.storage.local.set({ [StorageKey.SelectedBoxSlug]: boxSelect.value }).then(render);
});

render();
