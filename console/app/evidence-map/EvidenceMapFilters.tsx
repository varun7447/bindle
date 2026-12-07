'use client';

import { useState } from 'react';
import { Button, Card, Disclosure, Input, Label, TextField } from '@heroui/react';
import { SlidersIcon } from '@/components/Icons';
import { RouteButton } from '@/components/RouteButton';

export function EvidenceMapFilters({
  datasetId,
  agent,
  version,
  revision,
  experiment,
  hasFilters,
  filterCount,
}: {
  datasetId: string;
  agent: string;
  version: string;
  revision: string;
  experiment: string;
  hasFilters: boolean;
  filterCount: number;
}) {
  const [isExpanded, setIsExpanded] = useState(hasFilters);
  const applyFilters = () => {
    if (!isExpanded) {
      setIsExpanded(true);
      return;
    }
    (document.getElementById('evidence-map-filter-form') as HTMLFormElement | null)?.requestSubmit();
  };

  return (
    <Card className="evidence-map-filters" variant="default">
      <Disclosure isExpanded={isExpanded} onExpandedChange={setIsExpanded}>
        <Disclosure.Heading>
          <div className="evidence-map-filter-heading">
            <div className="section-title evidence-map-filter-summary">
              <div className="section-title-copy">
                <h2 id="map-filters-heading" className="h-icon">
                  <SlidersIcon />
                  Scope the map
                </h2>
                <span className="sub">
                  {hasFilters
                    ? `${filterCount} filter${filterCount === 1 ? '' : 's'} active for this investigation.`
                    : 'Optional filters; the default map shows all stored evidence.'}
                </span>
              </div>
            </div>
            <div className="evidence-map-filter-header-actions">
              {hasFilters ? <span className="badge badge-accent">{filterCount} active</span> : null}
              <Button type="button" variant="primary" size="sm" onPress={applyFilters}>
                Apply filters
              </Button>
            </div>
          </div>
        </Disclosure.Heading>
        <Disclosure.Content>
          <Disclosure.Body className="evidence-map-filter-body">
            <form id="evidence-map-filter-form" method="get" className="evidence-map-filter-form">
              <input type="hidden" name="dataset" value={datasetId} />
              <TextField name="agent" defaultValue={agent} variant="secondary">
                <Label>Agent</Label>
                <Input placeholder="refund-agent" />
              </TextField>
              <TextField name="version" defaultValue={version} variant="secondary">
                <Label>Version</Label>
                <Input placeholder="v2" />
              </TextField>
              <TextField name="revision" defaultValue={revision} variant="secondary">
                <Label>Dataset revision</Label>
                <Input inputMode="numeric" placeholder="Any" />
              </TextField>
              <TextField name="experiment" defaultValue={experiment} variant="secondary">
                <Label>Experiment ID</Label>
                <Input placeholder="ex_…" />
              </TextField>
              <div className="evidence-map-filter-actions">
                {hasFilters ? (
                  <RouteButton href={`/evidence-map?dataset=${datasetId}`} variant="secondary" size="sm">
                    Clear filters
                  </RouteButton>
                ) : null}
                <Button type="submit" variant="primary" size="sm">
                  Save filters
                </Button>
                <Button type="button" variant="secondary" size="sm" onPress={() => setIsExpanded(false)}>
                  Close
                </Button>
              </div>
            </form>
          </Disclosure.Body>
        </Disclosure.Content>
      </Disclosure>
    </Card>
  );
}
