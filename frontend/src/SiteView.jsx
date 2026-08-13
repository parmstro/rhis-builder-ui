import React, { useState, useEffect } from 'react';
import {
  ActionGroup,
  Button,
  Checkbox,
  Form,
  FormGroup,
  FormSelect,
  FormSelectOption,
  FormSection,
  Label,
  Radio,
  TextInput,
  Title,
} from '@patternfly/react-core';
import { api } from './api.js';

// ── CIDR ↔ netmask conversion ─────────────────────────────────────────────────

function cidrToNetmask(prefix) {
  const p = parseInt(prefix, 10);
  if (isNaN(p) || p < 0 || p > 32) return '';
  const mask = ~(0xFFFFFFFF >>> p) >>> 0;
  return [
    (mask >>> 24) & 0xFF,
    (mask >>> 16) & 0xFF,
    (mask >>> 8)  & 0xFF,
     mask         & 0xFF,
  ].join('.');
}

function netmaskToCidr(mask) {
  if (!/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(mask)) return '';
  const parts = mask.split('.').map(Number);
  if (parts.some(p => isNaN(p) || p < 0 || p > 255)) return '';
  const binary = parts.map(p => p.toString(2).padStart(8, '0')).join('');
  const m = binary.match(/^(1*)(0*)$/);
  if (!m) return '';
  return String(m[1].length);
}

// ── UpstreamDeploymentPicker ──────────────────────────────────────────────────
// Single-select: a disconnected deployment has exactly one upstream.
// Shows known saved deployments in a dropdown; "Other…" reveals a text input.
// Value is stored as basevars_upstream_connected_deployment: [domain] (single-element list).

function UpstreamDeploymentPicker({ id, value, onChange, knownDomains }) {
  const current = Array.isArray(value) ? (value[0] ?? '') : (value ?? '');

  // showManual must be local state — deriving it from `current` causes it to
  // collapse back to false the moment onChange([]) fires with an empty manual value.
  const startOther = current !== '' && !knownDomains.includes(current);
  const [showManual, setShowManual] = useState(startOther);
  const [manual, setManual]         = useState(startOther ? current : '');

  const SELECT_OTHER = '__other__';

  const handleSelect = (_, v) => {
    if (v === SELECT_OTHER) {
      setShowManual(true);
      // Don't call onChange yet — wait for the user to type something
    } else {
      setShowManual(false);
      setManual('');
      onChange(v ? [v] : []);
    }
  };

  const handleManual = (_, v) => {
    setManual(v);
    onChange(v.trim() ? [v.trim()] : []);
  };

  const selectValue = showManual ? SELECT_OTHER : current;

  return (
    <div>
      <FormSelect id={id} value={selectValue} onChange={handleSelect} style={{ maxWidth: 400 }}>
        <FormSelectOption value="" label="— select a deployment —" />
        {knownDomains.map(d => (
          <FormSelectOption key={d} value={d} label={d} />
        ))}
        <FormSelectOption value={SELECT_OTHER} label="Other (enter manually)…" />
      </FormSelect>

      {showManual && (
        <TextInput
          id={`${id}-manual`}
          value={manual}
          onChange={handleManual}
          placeholder="connected.domain.name"
          style={{ maxWidth: 400, marginTop: '0.5rem' }}
          autoFocus
        />
      )}

      {current && (
        <p style={{ fontSize: '0.8125rem', color: '#6a6e73', marginTop: '0.375rem' }}>
          Will set <code>basevars_upstream_connected_deployment: [{current}]</code>
        </p>
      )}
    </div>
  );
}

// ── DownstreamDeploymentList ──────────────────────────────────────────────────
// Multi-select: one connected deployment can feed multiple disconnected deployments,
// and in future a disconnected deployment may feed further downstream sites.
// Shows known saved deployments as checkboxes; free-text entry for unlisted domains.

function DownstreamDeploymentList({ id, value, onChange, knownDomains }) {
  const [draft, setDraft] = useState('');
  const selected = value ?? [];

  const toggle = (domain) => {
    const next = selected.includes(domain)
      ? selected.filter(d => d !== domain)
      : [...selected, domain];
    onChange(next);
  };

  const addDraft = () => {
    const d = draft.trim();
    if (!d || selected.includes(d)) { setDraft(''); return; }
    onChange([...selected, d]);
    setDraft('');
  };

  const remove = (domain) => onChange(selected.filter(d => d !== domain));
  const manualDomains = selected.filter(d => !knownDomains.includes(d));

  return (
    <div>
      {knownDomains.length > 0 && (
        <div style={{ marginBottom: '0.5rem' }}>
          {knownDomains.map(d => (
            <Checkbox
              key={d}
              id={`${id}-${d}`}
              label={d}
              isChecked={selected.includes(d)}
              onChange={() => toggle(d)}
              style={{ marginBottom: '0.25rem' }}
            />
          ))}
        </div>
      )}

      {manualDomains.length > 0 && (
        <div style={{ display: 'flex', gap: '0.375rem', flexWrap: 'wrap', marginBottom: '0.5rem' }}>
          {manualDomains.map(d => (
            <Label key={d} isCompact onClose={() => remove(d)}>{d}</Label>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.375rem' }}>
        <TextInput
          id={`${id}-draft`}
          value={draft}
          onChange={(_, v) => setDraft(v)}
          onKeyDown={e => e.key === 'Enter' && addDraft()}
          placeholder="Enter domain name…"
          style={{ flex: 1, maxWidth: 360 }}
        />
        <Button variant="secondary" size="sm" onClick={addDraft} isDisabled={!draft.trim()}>
          Add
        </Button>
      </div>
    </div>
  );
}

// ── SiteView ──────────────────────────────────────────────────────────────────

export default function SiteView({ config, onChange, onNext }) {
  // Local draft for the NTP textarea — preserves trailing newlines while typing.
  // null means "use the array from config"; a string means the user is mid-edit.
  const [ntpDraft, setNtpDraft] = useState(null);
  const [knownDomains, setKnownDomains] = useState([]);

  // Load saved deployments once so pairing fields can suggest known domains.
  useEffect(() => {
    api.listDeployments().then(r => setKnownDomains(r.deployments ?? [])).catch(() => {});
  }, []);

  const set = (key, value) => onChange({ ...config, [key]: value });

  function handlePrefixChange(v) {
    const netmask = cidrToNetmask(v);
    onChange({ ...config, default_network_prefix: v, default_network_mask: netmask });
  }

  function handleMaskChange(v) {
    const prefix = netmaskToCidr(v);
    onChange({ ...config, default_network_mask: v, default_network_prefix: prefix });
  }

  const ntpArray = config.rhis_time_servers ?? [];
  const ntpValue = ntpDraft !== null ? ntpDraft : ntpArray.join('\n');

  function handleNtpChange(e) {
    const raw = e.target.value;
    setNtpDraft(raw);
    // Persist parsed array without trailing-blank suppression causing cursor collapse
    onChange({ ...config, rhis_time_servers: raw.split('\n').map(s => s.trim()).filter(Boolean) });
  }

  function handleNtpBlur() {
    setNtpDraft(null);
  }

  return (
    <div style={{ maxWidth: 800 }}>
      <Title headingLevel="h2" size="xl" style={{ marginBottom: '1.5rem' }}>
        Site Configuration
      </Title>

      <Form>
        <FormSection title="Identity">
          <FormGroup label="Domain name" isRequired fieldId="domain">
            <TextInput
              id="domain"
              value={config.basevars_global_domain_name ?? ''}
              onChange={(_, v) => set('basevars_global_domain_name', v)}
              placeholder="example.com"
            />
          </FormGroup>
        </FormSection>

        <FormSection title="Network">
          <FormGroup label="Default network" fieldId="net">
            <TextInput
              id="net"
              value={config.default_network ?? ''}
              onChange={(_, v) => set('default_network', v)}
              placeholder="192.168.100.0"
            />
          </FormGroup>
          <FormGroup label="Prefix" fieldId="prefix">
            <TextInput
              id="prefix"
              value={config.default_network_prefix ?? ''}
              onChange={(_, v) => handlePrefixChange(v)}
              placeholder="24"
            />
          </FormGroup>
          <FormGroup label="Netmask" fieldId="mask">
            <TextInput
              id="mask"
              value={config.default_network_mask ?? ''}
              onChange={(_, v) => handleMaskChange(v)}
              placeholder="255.255.255.0"
            />
          </FormGroup>
        </FormSection>

        <FormSection title="Locale">
          <FormGroup label="Timezone" fieldId="tz">
            <TextInput
              id="tz"
              value={config.rhis_timezone ?? ''}
              onChange={(_, v) => set('rhis_timezone', v)}
              placeholder="America/Toronto"
            />
          </FormGroup>
          <FormGroup label="Locale" fieldId="locale">
            <TextInput
              id="locale"
              value={config.rhis_locale ?? ''}
              onChange={(_, v) => set('rhis_locale', v)}
              placeholder="en"
            />
          </FormGroup>
          <FormGroup label="City" fieldId="city">
            <TextInput
              id="city"
              value={config.rhis_primary_city ?? ''}
              onChange={(_, v) => set('rhis_primary_city', v)}
            />
          </FormGroup>
          <FormGroup label="State / Province" fieldId="state">
            <TextInput
              id="state"
              value={config.rhis_primary_state ?? ''}
              onChange={(_, v) => set('rhis_primary_state', v)}
            />
          </FormGroup>
        </FormSection>

        <FormSection title="NTP servers">
          <FormGroup label="NTP servers (one per line)" fieldId="ntp">
            <textarea
              id="ntp"
              rows={4}
              style={{ width: '100%', fontFamily: 'monospace', padding: '0.375rem' }}
              value={ntpValue}
              onChange={handleNtpChange}
              onBlur={handleNtpBlur}
              placeholder={'0.rhel.pool.ntp.org\n1.rhel.pool.ntp.org'}
            />
          </FormGroup>
        </FormSection>

        <FormSection title="Deployment type">
          <FormGroup fieldId="deployment-type">
            <Radio
              id="type-connected"
              name="deployment-type"
              label="Connected"
              description="This deployment syncs content directly from the Red Hat CDN."
              isChecked={!(config.basevars_disconnected_domain ?? false)}
              onChange={() => set('basevars_disconnected_domain', false)}
            />
            <Radio
              id="type-disconnected"
              name="deployment-type"
              label="Disconnected"
              description="This deployment is air-gapped and receives content from an upstream connected deployment."
              isChecked={config.basevars_disconnected_domain ?? false}
              onChange={() => set('basevars_disconnected_domain', true)}
              style={{ marginTop: '0.5rem' }}
            />
          </FormGroup>
        </FormSection>

        <FormSection title="Deployment pairing">
          {config.basevars_disconnected_domain ? (
            <>
              <FormGroup
                label="Upstream connected deployment"
                isRequired
                fieldId="upstream"
                helperText="The connected (lowside) deployment in this inventory that exports content to this air-gapped site."
              >
                <UpstreamDeploymentPicker
                  id="upstream"
                  value={config.basevars_upstream_connected_deployment ?? []}
                  onChange={v => set('basevars_upstream_connected_deployment', v)}
                  knownDomains={knownDomains.filter(
                    d => d !== (config.basevars_global_domain_name ?? '')
                  )}
                />
              </FormGroup>
              <FormGroup
                label="Add downstream disconnected deployment(s)"
                fieldId="downstream-dis"
                helperText="Optional. Set if this disconnected site itself exports content further downstream (grandfather–father–son topology)."
              >
                <DownstreamDeploymentList
                  id="downstream-dis"
                  value={config.basevars_downstream_disconnected_deployment ?? []}
                  onChange={v => set('basevars_downstream_disconnected_deployment', v)}
                  knownDomains={knownDomains.filter(
                    d => d !== (config.basevars_global_domain_name ?? '')
                  )}
                />
              </FormGroup>
            </>
          ) : (
            <FormGroup
              label="Add downstream disconnected deployment(s)"
              fieldId="downstream-con"
              helperText="The air-gapped (highside) deployment(s) this connected site exports content to. Upstream is always the Red Hat CDN."
            >
              <DownstreamDeploymentList
                id="downstream-con"
                value={config.basevars_downstream_disconnected_deployment ?? []}
                onChange={v => set('basevars_downstream_disconnected_deployment', v)}
                knownDomains={knownDomains.filter(
                  d => d !== (config.basevars_global_domain_name ?? '')
                )}
              />
            </FormGroup>
          )}
        </FormSection>

        <ActionGroup>
          <Button
            variant="primary"
            onClick={onNext}
            isDisabled={
              config.basevars_disconnected_domain &&
              (config.basevars_upstream_connected_deployment ?? []).length === 0
            }
            title={
              config.basevars_disconnected_domain &&
              (config.basevars_upstream_connected_deployment ?? []).length === 0
                ? 'Select an upstream connected deployment before continuing'
                : undefined
            }
          >
            Next: Components
          </Button>
        </ActionGroup>
      </Form>
    </div>
  );
}
