import React, { useState, useMemo } from 'react';
import {
  ActionGroup,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  Checkbox,
  EmptyState,
  EmptyStateBody,
  FormGroup,
  Label,
  SearchInput,
  Split,
  SplitItem,
  Tab,
  Tabs,
  TabTitleText,
  Title,
} from '@patternfly/react-core';

// ── Status badge colours ──────────────────────────────────────────────────────

const STATUS_COLOUR = {
  active:       'green',
  partial:      'gold',
  aspirational: 'blue',
  deprecated:   'grey',
};

// ── Entry identity ────────────────────────────────────────────────────────────
// Basket entries are uniquely identified by (id, arch, eus_minor).
// eus_minor null/undefined both represent the streaming instance.

function instanceKey(id, eus_minor) {
  return `${id}::${eus_minor ?? 'null'}`;
}

// ── Arch resolution ───────────────────────────────────────────────────────────

function entryArchs(entry) {
  if (entry.type === 'base') {
    return (entry.os?.architectures ?? []).map(a => a.id);
  }
  return entry.architectures ?? [];
}

function deriveArchTabs(catalog) {
  const ORDER = ['x86_64', 'aarch64', 'ppc64le', 's390x'];
  const seen = new Set(catalog.flatMap(entryArchs));
  return ORDER.filter(a => seen.has(a));
}

function entrySupportsArch(entry, arch, catalog) {
  const archs = entryArchs(entry);
  if (archs.length > 0) return archs.includes(arch);
  return (entry.requires ?? []).some(rid => {
    const base = catalog.find(e => e.id === rid);
    return base && entryArchs(base).includes(arch);
  });
}

// ── Basket instance label (for basket panel display) ──────────────────────────

function instanceLabel(entry, eus_minor) {
  return eus_minor ? `${entry.name} EUS ${eus_minor}` : entry.name;
}

// ── Default options builders ──────────────────────────────────────────────────

function buildDefaultStreamingOptions(entry, arch) {
  if (entry.type !== 'base') return {};
  const archDef = (entry.os?.architectures ?? []).find(a => a.id === arch);
  const def = archDef?.kickstart_default;
  return { kickstart_versions: def ? [def] : [] };
}

function buildDefaultEUSOptions(eus_minor) {
  return { kickstart_version: eus_minor };
}

// ── Dependency collection ─────────────────────────────────────────────────────
// Returns streaming dep IDs not yet in streamingInBasketIds, base-first.
// Only resolves streaming (eus_minor: null) dependencies — EUS base instances
// must be added explicitly by the operator.

function collectStreamingRequirements(id, catalog, streamingInBasketIds) {
  const result = [];
  const seen = new Set(streamingInBasketIds);
  seen.add(id);

  function walk(eid) {
    const e = catalog.find(c => c.id === eid);
    for (const rid of e?.requires ?? []) {
      if (!seen.has(rid)) {
        seen.add(rid);
        walk(rid);
        result.push(rid);
      }
    }
  }
  walk(id);
  return result;
}

// ── StreamingOptions ──────────────────────────────────────────────────────────
// Multi-select kickstart version checkboxes for streaming base instances.

function StreamingOptions({ entry, arch, options, onChange }) {
  const archDef = (entry.os?.architectures ?? []).find(a => a.id === arch);
  if (!archDef) return null;

  const selected = options.kickstart_versions ?? [];
  const toggleVersion = (ver) => {
    const next = selected.includes(ver)
      ? selected.filter(v => v !== ver)
      : [...selected, ver];
    onChange({ ...options, kickstart_versions: next });
  };

  return (
    <div
      style={{ marginTop: '0.75rem', paddingTop: '0.75rem', borderTop: '1px solid #d2d2d2' }}
      onClick={e => e.stopPropagation()}
    >
      <FormGroup label={`${arch} kickstart versions`} fieldId={`ks-${entry.id}-${arch}`}>
        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', marginTop: '0.25rem' }}>
          {(archDef.kickstart_versions ?? []).map(ver => (
            <Checkbox
              key={ver}
              id={`ks-${entry.id}-${arch}-${ver}`}
              label={ver}
              isChecked={selected.includes(ver)}
              onChange={() => toggleVersion(ver)}
            />
          ))}
        </div>
      </FormGroup>
    </div>
  );
}

// ── EUSInstanceRow ────────────────────────────────────────────────────────────
// Read-only display for an EUS base instance's locked kickstart version.

function EUSInstanceRow({ eus_minor, isLocked, onRemove }) {
  return (
    <div
      style={{
        marginTop: '0.5rem',
        paddingTop: '0.5rem',
        borderTop: '1px solid #d2d2d2',
        fontSize: '0.875rem',
        color: '#6a6e73',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
      }}
      onClick={e => e.stopPropagation()}
    >
      <span>EUS {eus_minor} — kickstart locked to <strong>{eus_minor}</strong></span>
      {isLocked ? (
        <span
          title="Required by a selected layered SOE"
          style={{ cursor: 'help', padding: '0 0.375rem' }}
        >
          🔒
        </span>
      ) : (
        <Button variant="plain" size="sm" onClick={onRemove} aria-label={`Remove EUS ${eus_minor}`}>
          ✕
        </Button>
      )}
    </div>
  );
}

// ── EUSMinorButtons ───────────────────────────────────────────────────────────
// Inline row of "Add minor" buttons for available EUS minors.
// availableMinors: all minors that can be added (base: from catalog; layered: from basket)
// inBasketMinors:  minors already in basket for this entry

function EUSMinorButtons({ availableMinors, inBasketMinors, onAdd }) {
  if (availableMinors.length === 0) return null;

  return (
    <div
      style={{ marginTop: '0.75rem', paddingTop: '0.75rem', borderTop: '1px solid #d2d2d2' }}
      onClick={e => e.stopPropagation()}
    >
      <span style={{ fontSize: '0.8125rem', color: '#6a6e73', marginRight: '0.5rem' }}>
        EUS:
      </span>
      {availableMinors.map(minor => (
        inBasketMinors.includes(minor) ? (
          <Label key={minor} color="blue" isCompact style={{ marginRight: '0.375rem' }}>
            {minor} ✓
          </Label>
        ) : (
          <Button
            key={minor}
            variant="secondary"
            size="sm"
            style={{ marginRight: '0.375rem' }}
            onClick={() => onAdd(minor)}
          >
            + {minor}
          </Button>
        )
      ))}
    </div>
  );
}

// ── BundleCard ────────────────────────────────────────────────────────────────

function BundleCard({
  entry, arch,
  isStreamingSelected, isStreamingLocked, streamingLockedBy,
  eusInstancesInBasket,
  availableEUSMinors,
  streamingOptions,
  onAddStreaming, onRemoveStreaming, onAddEUS, onRemoveEUS, onOptionsChange,
}) {
  const handleCardClick = () => {
    if (isStreamingLocked) return;
    if (isStreamingSelected) onRemoveStreaming();
    else onAddStreaming();
  };

  const inBasketMinors = eusInstancesInBasket.map(s => s.eus_minor);
  const hasAnyInstance  = isStreamingSelected || inBasketMinors.length > 0;

  return (
    <Card
      isSelectable={!isStreamingLocked}
      isSelected={hasAnyInstance}
      onClick={handleCardClick}
      style={{
        marginBottom: '0.75rem',
        cursor: isStreamingLocked ? 'default' : 'pointer',
      }}
    >
      <CardHeader>
        <Split hasGutter style={{ width: '100%', alignItems: 'flex-start' }}>
          <SplitItem>
            <Checkbox
              id={`select-${entry.id}-${arch}`}
              isChecked={isStreamingSelected || isStreamingLocked}
              isDisabled={isStreamingLocked}
              onChange={handleCardClick}
              onClick={e => e.stopPropagation()}
            />
          </SplitItem>
          <SplitItem isFilled>
            <CardTitle>{entry.name}</CardTitle>
            <div style={{ marginTop: '0.25rem', display: 'flex', gap: '0.375rem', flexWrap: 'wrap' }}>
              <Label color={STATUS_COLOUR[entry.status] ?? 'grey'} isCompact>{entry.status}</Label>
              <Label color="purple" isCompact>{entry.type}</Label>
              {(entry.requires ?? []).map(r => (
                <Label key={r} color="orange" isCompact>requires: {r}</Label>
              ))}
              {isStreamingLocked && (
                <Label color="blue" isCompact>
                  required by: {[...streamingLockedBy].join(', ')}
                </Label>
              )}
            </div>
          </SplitItem>
        </Split>
      </CardHeader>
      <CardBody>
        <p style={{ fontSize: '0.875rem', color: '#6a6e73', margin: 0 }}>
          {entry.description}
        </p>

        {/* Streaming options: multi-select kickstart for base entries */}
        {isStreamingSelected && entry.type === 'base' && (
          <StreamingOptions
            entry={entry}
            arch={arch}
            options={streamingOptions ?? {}}
            onChange={onOptionsChange}
          />
        )}

        {/* EUS add buttons */}
        <EUSMinorButtons
          availableMinors={availableEUSMinors}
          inBasketMinors={inBasketMinors}
          onAdd={onAddEUS}
        />

        {/* EUS instance rows (read-only kickstart) */}
        {eusInstancesInBasket.map(s => (
          <EUSInstanceRow
            key={s.eus_minor}
            eus_minor={s.eus_minor}
            isLocked={s.isLocked}
            onRemove={() => onRemoveEUS(s.eus_minor)}
          />
        ))}
      </CardBody>
    </Card>
  );
}

// ── ArchPanel ─────────────────────────────────────────────────────────────────
// Independent catalog browser + basket for one architecture.

function ArchPanel({ arch, catalog, selections, onSelectionChange, onNext }) {
  const [filterType, setFilterType] = useState('all');
  const [search, setSearch]         = useState('');

  const archSelections = selections.filter(s => s.arch === arch);

  // Instance presence index
  const inBasket = useMemo(
    () => new Set(archSelections.map(s => instanceKey(s.id, s.eus_minor))),
    [archSelections]
  );

  const streamingInBasket = (id) => inBasket.has(instanceKey(id, null));
  const eusInstancesFor   = (id) => archSelections.filter(s => s.id === id && (s.eus_minor ?? null) !== null);

  // EUS base instances currently in the basket for this arch
  const eusBaseInstances = useMemo(
    () => archSelections.filter(s => {
      const e = catalog.find(c => c.id === s.id);
      return e?.type === 'base' && (s.eus_minor ?? null) !== null;
    }),
    [archSelections, catalog]
  );

  // Reverse dependency index: instanceKey → Set of instanceKeys that require it.
  // Streaming layered locks streaming base; EUS layered locks same-minor EUS base.
  const requiredBy = useMemo(() => {
    const index = {};
    for (const s of archSelections) {
      const e = catalog.find(c => c.id === s.id);
      for (const rid of e?.requires ?? []) {
        const k = instanceKey(rid, s.eus_minor);
        if (!index[k]) index[k] = new Set();
        index[k].add(instanceKey(s.id, s.eus_minor));
      }
    }
    return index;
  }, [archSelections, catalog]);

  const isInstanceLocked = (id, eus_minor) =>
    (requiredBy[instanceKey(id, eus_minor)]?.size ?? 0) > 0;

  // Returns human-readable entry names that hold a lock on the given instance.
  const lockedByFor = (id, eus_minor) => {
    const deps = requiredBy[instanceKey(id, eus_minor)];
    if (!deps) return new Set();
    return new Set(
      [...deps].map(k => {
        const [depId] = k.split('::');
        const e = catalog.find(c => c.id === depId);
        return e?.name ?? depId;
      })
    );
  };

  // ── Actions ──────────────────────────────────────────────────────────────────

  const addStreaming = (id) => {
    if (streamingInBasket(id)) return;
    const entry = catalog.find(e => e.id === id);
    if (!entry) return;

    const streamingIds = new Set(
      archSelections.filter(s => (s.eus_minor ?? null) === null).map(s => s.id)
    );
    const depIds = collectStreamingRequirements(id, catalog, streamingIds);
    const depsToAdd = depIds.map(rid => {
      const req = catalog.find(e => e.id === rid);
      return { id: rid, arch, eus_minor: null, options: buildDefaultStreamingOptions(req, arch) };
    });

    onSelectionChange([
      ...selections,
      ...depsToAdd,
      { id, arch, eus_minor: null, options: buildDefaultStreamingOptions(entry, arch) },
    ]);
  };

  // EUS instances must be added explicitly; no auto-dependency resolution.
  // The corresponding EUS base must already be in the basket before adding a layered EUS.
  const addEUSInstance = (id, eus_minor) => {
    if (inBasket.has(instanceKey(id, eus_minor))) return;
    onSelectionChange([
      ...selections,
      { id, arch, eus_minor, options: buildDefaultEUSOptions(eus_minor) },
    ]);
  };

  const removeInstance = (id, eus_minor) => {
    if (isInstanceLocked(id, eus_minor)) return;
    onSelectionChange(
      selections.filter(s => !(
        s.id === id &&
        s.arch === arch &&
        (s.eus_minor ?? null) === (eus_minor ?? null)
      ))
    );
  };

  const setStreamingOptions = (id, options) => {
    onSelectionChange(
      selections.map(s =>
        s.id === id && s.arch === arch && (s.eus_minor ?? null) === null
          ? { ...s, options }
          : s
      )
    );
  };

  // ── Available EUS minors per catalog entry ────────────────────────────────────
  // Base: all supported_minors from catalog.
  // Layered: only EUS minors for which a required base EUS instance is in the basket.

  const availableEUSMinorsFor = (entry) => {
    if (entry.type === 'base') {
      return entry.os?.eus?.available ? (entry.os.eus.supported_minors ?? []) : [];
    }
    const minors = new Set();
    for (const rid of entry.requires ?? []) {
      for (const s of eusBaseInstances) {
        if (s.id === rid) minors.add(s.eus_minor);
      }
    }
    return [...minors];
  };

  // ── Visible catalog entries ───────────────────────────────────────────────────

  const visible = useMemo(() => {
    const typeOrder = { base: 0, layered: 1, custom: 2 };
    return catalog
      .filter(e => entrySupportsArch(e, arch, catalog))
      .sort((a, b) =>
        (typeOrder[a.type] ?? 9) - (typeOrder[b.type] ?? 9) ||
        a.name.localeCompare(b.name)
      )
      .filter(e => {
        if (filterType !== 'all' && e.type !== filterType) return false;
        if (search &&
            !e.name.toLowerCase().includes(search.toLowerCase()) &&
            !e.id.toLowerCase().includes(search.toLowerCase())) return false;
        return true;
      });
  }, [catalog, arch, filterType, search]);

  return (
    <Split hasGutter style={{ marginTop: '1rem' }}>
      {/* ── Left: catalog browser ── */}
      <SplitItem style={{ flex: '1 1 60%', minWidth: 0 }}>
        <div style={{ marginBottom: '0.75rem', display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
          <SearchInput
            placeholder="Search catalog…"
            value={search}
            onChange={(_, v) => setSearch(v)}
            onClear={() => setSearch('')}
            style={{ flex: '1 1 200px' }}
          />
          <div style={{ display: 'flex', gap: '0.375rem' }}>
            {['all', 'base', 'layered'].map(t => (
              <Button
                key={t}
                variant={filterType === t ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setFilterType(t)}
              >
                {t.charAt(0).toUpperCase() + t.slice(1)}
              </Button>
            ))}
          </div>
        </div>

        {visible.length === 0 ? (
          <EmptyState>
            <EmptyStateBody>No catalog entries match your filter.</EmptyStateBody>
          </EmptyState>
        ) : (
          visible.map(entry => {
            const eusInBasket = eusInstancesFor(entry.id).map(s => ({
              ...s,
              isLocked: isInstanceLocked(entry.id, s.eus_minor),
            }));
            return (
              <BundleCard
                key={entry.id}
                entry={entry}
                arch={arch}
                isStreamingSelected={streamingInBasket(entry.id)}
                isStreamingLocked={isInstanceLocked(entry.id, null)}
                streamingLockedBy={lockedByFor(entry.id, null)}
                eusInstancesInBasket={eusInBasket}
                availableEUSMinors={availableEUSMinorsFor(entry)}
                streamingOptions={
                  archSelections.find(s => s.id === entry.id && (s.eus_minor ?? null) === null)
                    ?.options ?? {}
                }
                onAddStreaming={() => addStreaming(entry.id)}
                onRemoveStreaming={() => removeInstance(entry.id, null)}
                onAddEUS={(minor) => addEUSInstance(entry.id, minor)}
                onRemoveEUS={(minor) => removeInstance(entry.id, minor)}
                onOptionsChange={(opts) => setStreamingOptions(entry.id, opts)}
              />
            );
          })
        )}
      </SplitItem>

      {/* ── Right: selection basket ── */}
      <SplitItem style={{ flex: '0 0 300px', minWidth: 240 }}>
        <Card>
          <CardHeader>
            <CardTitle>
              Selected ({arch}) <Badge isRead>{archSelections.length}</Badge>
            </CardTitle>
          </CardHeader>
          <CardBody>
            {archSelections.length === 0 ? (
              <p style={{ color: '#6a6e73', fontSize: '0.875rem' }}>
                Select one or more catalog entries from the left panel.
              </p>
            ) : (
              <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
                {archSelections.map(s => {
                  const entry  = catalog.find(e => e.id === s.id);
                  if (!entry) return null;
                  const locked = isInstanceLocked(s.id, s.eus_minor);
                  const label  = instanceLabel(entry, s.eus_minor);
                  const key    = instanceKey(s.id, s.eus_minor);
                  return (
                    <li key={key} style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '0.375rem 0',
                      borderBottom: '1px solid #f0f0f0',
                    }}>
                      <span style={{ fontSize: '0.875rem' }}>{label}</span>
                      {locked ? (
                        <span
                          title={`Required by: ${[...lockedByFor(s.id, s.eus_minor)].join(', ')}`}
                          aria-label={`Locked — required by: ${[...lockedByFor(s.id, s.eus_minor)].join(', ')}`}
                          style={{ color: '#6a6e73', padding: '0 0.375rem', cursor: 'help' }}
                        >
                          🔒
                        </span>
                      ) : (
                        <Button
                          variant="plain"
                          size="sm"
                          onClick={() => removeInstance(s.id, s.eus_minor)}
                          aria-label={`Remove ${label}`}
                        >
                          ✕
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </CardBody>
        </Card>

        <ActionGroup style={{ marginTop: '1rem' }}>
          <Button
            variant="primary"
            isDisabled={selections.length === 0}
            onClick={onNext}
          >
            Next: Review + Export
          </Button>
        </ActionGroup>
      </SplitItem>
    </Split>
  );
}

// ── SOEView ───────────────────────────────────────────────────────────────────

export default function SOEView({ catalog, selections, onChange, onNext }) {
  const archTabs = useMemo(() => deriveArchTabs(catalog), [catalog]);
  const [activeTab, setActiveTab] = useState(0);

  if (archTabs.length === 0) {
    return (
      <EmptyState>
        <EmptyStateBody>No catalog entries loaded.</EmptyStateBody>
      </EmptyState>
    );
  }

  return (
    <div>
      <Title headingLevel="h2" size="xl" style={{ marginBottom: '1rem' }}>
        SOE Templates
      </Title>

      <Tabs
        activeKey={activeTab}
        onSelect={(_, k) => setActiveTab(Number(k))}
        isBox
      >
        {archTabs.map((arch, idx) => (
          <Tab key={arch} eventKey={idx} title={<TabTitleText>{arch}</TabTitleText>}>
            <ArchPanel
              arch={arch}
              catalog={catalog}
              selections={selections}
              onSelectionChange={onChange}
              onNext={onNext}
            />
          </Tab>
        ))}
      </Tabs>
    </div>
  );
}
