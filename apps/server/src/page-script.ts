const SHARED_SCRIPT = String.raw`
function decode(value) {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0)).buffer;
}
function encode(buffer) {
  const text = Array.from(new Uint8Array(buffer), (byte) => String.fromCharCode(byte)).join('');
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function browserLocale() {
  return { language: navigator.language, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone };
}
async function postJson(url, body) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error('refused');
  return response.json();
}
const form = document.getElementById('passkey-form');
const status = document.getElementById('status');
`;

const REGISTRATION_SCRIPT = String.raw`
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  status.textContent = '';
  try {
    const options = await postJson(form.dataset.optionsUrl, { displayName: form.elements.displayName.value });
    options.challenge = decode(options.challenge);
    options.user.id = decode(options.user.id);
    if (options.excludeCredentials) options.excludeCredentials.forEach((credential) => { credential.id = decode(credential.id); });
    const created = await navigator.credentials.create({ publicKey: options });
    await postJson(form.dataset.verifyUrl, {
      browser: browserLocale(),
      response: {
        id: created.id,
        rawId: encode(created.rawId),
        type: created.type,
        authenticatorAttachment: created.authenticatorAttachment || undefined,
        clientExtensionResults: created.getClientExtensionResults(),
        response: {
          clientDataJSON: encode(created.response.clientDataJSON),
          attestationObject: encode(created.response.attestationObject),
          transports: created.response.getTransports(),
        },
      },
    });
    document.getElementById('registration').remove();
    document.getElementById('done').hidden = false;
  } catch (error) {
    status.textContent = 'The passkey could not be created. Check the link and try again.';
  }
});
`;

const APPROVAL_SCRIPT = String.raw`
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  status.textContent = '';
  try {
    const options = await postJson(form.dataset.optionsUrl, {});
    options.challenge = decode(options.challenge);
    const asserted = await navigator.credentials.get({ publicKey: options });
    await postJson(form.dataset.verifyUrl, {
      response: {
        id: asserted.id,
        rawId: encode(asserted.rawId),
        type: asserted.type,
        authenticatorAttachment: asserted.authenticatorAttachment || undefined,
        clientExtensionResults: asserted.getClientExtensionResults(),
        response: {
          clientDataJSON: encode(asserted.response.clientDataJSON),
          authenticatorData: encode(asserted.response.authenticatorData),
          signature: encode(asserted.response.signature),
          userHandle: asserted.response.userHandle ? encode(asserted.response.userHandle) : undefined,
        },
      },
    });
    document.getElementById('approval').remove();
    document.getElementById('done').hidden = false;
  } catch (error) {
    status.textContent = 'The approval was refused. Check the link and try again with your passkey.';
  }
});
`;

const COPY_SCRIPT = String.raw`
const copyButton = document.getElementById('copy-url');
copyButton.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(document.getElementById('mcp-url').textContent);
    copyButton.textContent = 'Copied';
  } catch (error) {
    copyButton.textContent = 'Select the address and copy it';
  }
});
`;

const SIGN_IN_SCRIPT = String.raw`
const roleSelect = form.elements.role;
const roleSummary = document.getElementById('role-summary');
const confirmedHost = form.elements.confirmedHost;
const submitButton = form.querySelector('button[type="submit"]');
roleSelect.addEventListener('change', () => {
  roleSummary.textContent = roleSelect.selectedOptions[0].dataset.summary;
});
if (confirmedHost) {
  confirmedHost.addEventListener('input', () => {
    submitButton.disabled = confirmedHost.value.trim().toLowerCase() !== form.dataset.redirectHost;
  });
}
const typedHost = () => (confirmedHost ? confirmedHost.value : undefined);
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  status.textContent = '';
  try {
    const options = await postJson(form.dataset.optionsUrl + window.location.search, { role: roleSelect.value, confirmedHost: typedHost() });
    options.challenge = decode(options.challenge);
    const asserted = await navigator.credentials.get({ publicKey: options });
    const result = await postJson(form.dataset.submitUrl + window.location.search, {
      role: roleSelect.value,
      confirmedHost: typedHost(),
      browser: browserLocale(),
      response: {
        id: asserted.id,
        rawId: encode(asserted.rawId),
        type: asserted.type,
        authenticatorAttachment: asserted.authenticatorAttachment || undefined,
        clientExtensionResults: asserted.getClientExtensionResults(),
        response: {
          clientDataJSON: encode(asserted.response.clientDataJSON),
          authenticatorData: encode(asserted.response.authenticatorData),
          signature: encode(asserted.response.signature),
          userHandle: asserted.response.userHandle ? encode(asserted.response.userHandle) : undefined,
        },
      },
    });
    window.location.assign(result.redirectTo);
  } catch (error) {
    status.textContent = 'Sign-in was refused. Try again with the passkey you created.';
  }
});
`;

export const REGISTRATION_PAGE_SCRIPT = `${SHARED_SCRIPT}${REGISTRATION_SCRIPT}${COPY_SCRIPT}`;
export const SIGN_IN_PAGE_SCRIPT = `${SHARED_SCRIPT}${SIGN_IN_SCRIPT}`;
export const APPROVAL_PAGE_SCRIPT = `${SHARED_SCRIPT}${APPROVAL_SCRIPT}`;
export const NO_SCRIPT = '';
