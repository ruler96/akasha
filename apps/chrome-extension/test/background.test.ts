import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACTION_TITLE_DEFAULT, BADGE_TEXT_ATTENTION, BADGE_TEXT_CLEAR, NO_BOX_MESSAGE, REMEMBER_MENU_ID } from '../src/constants';
import { rememberText } from '../src/remember';

vi.mock('../src/remember', () => ({ rememberText: vi.fn() }));

const SELECTED_TEXT = 'Synthetic roadmap review moved to Friday';
const PAGE_ADDRESS = 'https://example.test/page';

const chromeStub = {
  runtime: { onInstalled: { addListener: vi.fn() }, onMessage: { addListener: vi.fn() } },
  contextMenus: { create: vi.fn(), onClicked: { addListener: vi.fn() } },
  action: { setBadgeText: vi.fn(), setTitle: vi.fn() },
};

type ClickListener = (information: { menuItemId: string; selectionText?: string; pageUrl?: string }) => void;

async function settle(): Promise<void> {
  await vi.waitFor(() => expect(chromeStub.action.setTitle).toHaveBeenCalled());
}

describe('context menu remember', () => {
  let clickListener: ClickListener;

  beforeAll(async () => {
    vi.stubGlobal('chrome', chromeStub);
    await import('../src/background');
    [clickListener] = chromeStub.contextMenus.onClicked.addListener.mock.calls[0] as [ClickListener];
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('remembers the selected text from the page with the same call the popup uses', async () => {
    vi.mocked(rememberText).mockResolvedValueOnce(undefined);
    clickListener({ menuItemId: REMEMBER_MENU_ID, selectionText: SELECTED_TEXT, pageUrl: PAGE_ADDRESS });
    await settle();
    expect(rememberText).toHaveBeenCalledWith({ text: SELECTED_TEXT, pageAddress: PAGE_ADDRESS });
    expect(chromeStub.action.setBadgeText).toHaveBeenCalledWith({ text: BADGE_TEXT_CLEAR });
    expect(chromeStub.action.setTitle).toHaveBeenCalledWith({ title: ACTION_TITLE_DEFAULT });
  });

  it('shows a visible error when no box is picked, and never remembers silently', async () => {
    vi.mocked(rememberText).mockRejectedValueOnce(new Error(NO_BOX_MESSAGE));
    clickListener({ menuItemId: REMEMBER_MENU_ID, selectionText: SELECTED_TEXT, pageUrl: PAGE_ADDRESS });
    await settle();
    expect(chromeStub.action.setBadgeText).toHaveBeenCalledWith({ text: BADGE_TEXT_ATTENTION });
    expect(chromeStub.action.setTitle).toHaveBeenCalledWith({ title: NO_BOX_MESSAGE });
  });

  it('ignores clicks on another menu item', () => {
    clickListener({ menuItemId: 'other-menu', selectionText: SELECTED_TEXT, pageUrl: PAGE_ADDRESS });
    expect(rememberText).not.toHaveBeenCalled();
  });

  it('ignores a click without a selection', () => {
    clickListener({ menuItemId: REMEMBER_MENU_ID, pageUrl: PAGE_ADDRESS });
    expect(rememberText).not.toHaveBeenCalled();
  });
});
