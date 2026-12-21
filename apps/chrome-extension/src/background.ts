import {
  ACTION_TITLE_DEFAULT,
  BADGE_TEXT_ATTENTION,
  BADGE_TEXT_CLEAR,
  MessageKind,
  REMEMBER_MENU_ID,
  REMEMBER_MENU_TITLE,
  SELECTION_CONTEXT,
  UNKNOWN_ERROR_MESSAGE,
} from './constants';
import { signIn } from './extension-auth';
import { rememberText } from './remember';

type ExtensionMessage = { kind: MessageKind.SignIn } | { kind: MessageKind.Remember; text: string; pageAddress: string | undefined };
type Answer = { ok: true } | { ok: false; error: string };

function errorMessageOf({ error }: { error: unknown }): string {
  if (error instanceof Error) return error.message;
  return UNKNOWN_ERROR_MESSAGE;
}

async function handledOf({ message }: { message: ExtensionMessage }): Promise<void> {
  if (message.kind === MessageKind.SignIn) return signIn();
  return rememberText({ text: message.text, pageAddress: message.pageAddress });
}

async function showSuccessOf(): Promise<void> {
  await chrome.action.setBadgeText({ text: BADGE_TEXT_CLEAR });
  await chrome.action.setTitle({ title: ACTION_TITLE_DEFAULT });
}

async function showFailureOf({ error }: { error: unknown }): Promise<void> {
  await chrome.action.setBadgeText({ text: BADGE_TEXT_ATTENTION });
  await chrome.action.setTitle({ title: errorMessageOf({ error }) });
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: REMEMBER_MENU_ID, title: REMEMBER_MENU_TITLE, contexts: [SELECTION_CONTEXT] });
});

chrome.contextMenus.onClicked.addListener((information) => {
  if (information.menuItemId !== REMEMBER_MENU_ID) return;
  if (information.selectionText === undefined) return;
  handledOf({
    message: { kind: MessageKind.Remember, text: information.selectionText, pageAddress: information.pageUrl },
  }).then(showSuccessOf, (error: unknown) => showFailureOf({ error }));
});

chrome.runtime.onMessage.addListener((message: ExtensionMessage, _sender, sendResponse: (answer: Answer) => void) => {
  handledOf({ message }).then(
    () => sendResponse({ ok: true }),
    (error: unknown) => sendResponse({ ok: false, error: errorMessageOf({ error }) }),
  );
  return true;
});
