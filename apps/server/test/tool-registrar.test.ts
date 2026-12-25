import { CONNECTION_SETUP_HINT } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { OWNER_SELECTION_LIMITED_MESSAGE, TEXT_RESPONSE_TYPE } from '../src/constants';
import { errorResult } from '../src/envelope';
import { type ToolResult } from '../src/types/envelope.types';
import { hintingToolServerOf, refusingToolServerOf } from '../src/tool-registrar';
import { type ToolServer } from '../src/types/tool-registrar.types';

type RecordedHandler = (...parameters: never[]) => unknown;

const TOOL_CONFIG = { description: 'Probe', inputSchema: z.object({}) };
const SUCCESS: ToolResult = { content: [{ type: TEXT_RESPONSE_TYPE, text: 'done' }] };
const HINT_CONTENT = { type: TEXT_RESPONSE_TYPE, text: JSON.stringify(CONNECTION_SETUP_HINT) };

function recordingToolServerOf(): { toolServer: ToolServer; recorded: RecordedHandler[] } {
  const recorded: RecordedHandler[] = [];
  return {
    recorded,
    toolServer: {
      registerTool: (name, config, handler) => {
        recorded.push(handler);
      },
    },
  };
}

describe('tool registrars', () => {
  it('replaces the handler of every tool registered through a refusing tool server', async () => {
    const { toolServer, recorded } = recordingToolServerOf();
    refusingToolServerOf({ toolServer }).registerTool('probe', TOOL_CONFIG, async () => SUCCESS);
    const [refusing] = recorded;
    expect(await refusing?.()).toEqual(errorResult({ message: OWNER_SELECTION_LIMITED_MESSAGE }));
  });

  it('appends the connection setup hint to the result of every tool registered through a hinting tool server', async () => {
    const { toolServer, recorded } = recordingToolServerOf();
    hintingToolServerOf({ toolServer }).registerTool('probe', TOOL_CONFIG, async () => SUCCESS);
    const [hinting] = recorded;
    expect(await hinting?.()).toEqual({ content: [...SUCCESS.content, HINT_CONTENT] });
  });
});
