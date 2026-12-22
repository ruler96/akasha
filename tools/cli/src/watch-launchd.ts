export type LaunchAgentArguments = { label: string; programArguments: string[]; logPath: string };

const XML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };

function xmlTextOf({ text }: { text: string }): string {
  return text.replace(/[&<>]/g, (character) => XML_ESCAPES[character]);
}

function stringElementOf({ text }: { text: string }): string {
  return `<string>${xmlTextOf({ text })}</string>`;
}

export function launchAgentPlistOf({ label, programArguments, logPath }: LaunchAgentArguments): string {
  const argumentElements = programArguments.map((argument) => `    ${stringElementOf({ text: argument })}`).join('\n');
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    '  <key>Label</key>',
    `  ${stringElementOf({ text: label })}`,
    '  <key>ProgramArguments</key>',
    '  <array>',
    argumentElements,
    '  </array>',
    '  <key>RunAtLoad</key>',
    '  <true/>',
    '  <key>KeepAlive</key>',
    '  <true/>',
    '  <key>StandardOutPath</key>',
    `  ${stringElementOf({ text: logPath })}`,
    '  <key>StandardErrorPath</key>',
    `  ${stringElementOf({ text: logPath })}`,
    '</dict>',
    '</plist>',
    '',
  ].join('\n');
}
