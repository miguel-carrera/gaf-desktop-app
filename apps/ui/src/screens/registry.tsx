import type { Registry } from '@gaf/console-core/ipc';
import { useState, type ReactNode } from 'react';
import { PublishLibrary } from '@/components/actions';
import { Empty, ExpandIcon, Facts, IssueList, QueryView, SearchField } from '@/components/common';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { valueLabel } from '@/lib/format';
import { useLibraries, useRegistry } from '@/queries';

type Properties = Record<string, unknown>;

/** Reads a property that should be text. The registry's files are free-form. */
const text = (properties: Properties, name: string) => {
  const value = properties[name];
  return typeof value === 'string' ? value : undefined;
};

function PropertyValue({ value }: { value: unknown }): ReactNode {
  if (typeof value === 'string') return value;
  return <pre className="text-xs whitespace-pre-wrap">{JSON.stringify(value, null, 2)}</pre>;
}

function RegistryRow({
  id,
  name,
  description,
  detail,
  properties,
}: {
  id: string;
  name: string;
  description: string | undefined;
  detail: string | undefined;
  properties: Properties;
}) {
  return (
    <li className="border-t first:border-t-0">
      <details className="group">
        <summary className="hover:bg-accent/50 focus-visible:ring-ring grid cursor-pointer grid-cols-[11rem_minmax(0,1fr)_10rem_1rem] items-start gap-4 py-2.5 text-sm outline-none focus-visible:ring-2">
          <span className="font-medium break-words">{name}</span>
          <span>{description}</span>
          <span className="text-muted-foreground break-words">{detail}</span>
          <ExpandIcon />
        </summary>
        <div className="bg-muted/60 mb-3 rounded-md p-4">
          <Facts
            items={[
              ['ID', id],
              ...Object.entries(properties)
                .filter(
                  ([, value]) =>
                    value !== null && value !== '' && !(Array.isArray(value) && value.length === 0),
                )
                .map(([key, value]): [string, ReactNode] => [
                  valueLabel(key),
                  <PropertyValue value={value} />,
                ]),
            ]}
          />
        </div>
      </details>
    </li>
  );
}

function RegistryContent({ registry, workspaceId }: { registry: Registry; workspaceId: string }) {
  const query = useLibraries(workspaceId);
  const [search, setSearch] = useState('');
  const words = search.trim().toLowerCase();
  // Searches every property, so a table's field can be found by name.
  const matches = (item: unknown) => JSON.stringify(item).toLowerCase().includes(words);

  const storageNames = new Map(
    registry.storageNodes.map(({ id, properties }) => [id, text(properties, 'alias') ?? id]),
  );
  const entities = registry.entities.filter(matches);
  const storage = registry.storageNodes.filter(matches);
  const libraries = query.data?.filter(matches) ?? [];
  const allowedValues = registry.allowedValues.filter(matches);
  const empty = <Empty>{words ? 'Nothing matches your search.' : 'Nothing is registered.'}</Empty>;

  return (
    <div className="space-y-4">
      <header className="flex items-center gap-2">
        <h1 className="mr-auto text-xl font-semibold">Registry</h1>
        <SearchField label="Search registry" value={search} onChange={setSearch} />
      </header>
      <IssueList issues={registry.issues} explain />
      <Tabs defaultValue="data">
        <TabsList aria-label="Registry">
          <TabsTrigger value="data">Data ({entities.length})</TabsTrigger>
          <TabsTrigger value="storage">Storage ({storage.length})</TabsTrigger>
          <TabsTrigger value="libraries">Shared libraries ({libraries.length})</TabsTrigger>
          <TabsTrigger value="values">Allowed values ({allowedValues.length})</TabsTrigger>
        </TabsList>
        <TabsContent value="data">
          {entities.length === 0 && empty}
          <ul>
            {entities.map(({ id, kind, properties }) => {
              const storageId = text(properties, 'storage_id');
              return (
                <RegistryRow
                  key={id}
                  id={id}
                  name={text(properties, 'title') ?? id}
                  description={text(properties, 'description')}
                  detail={storageId ? (storageNames.get(storageId) ?? storageId) : valueLabel(kind)}
                  properties={{ kind, ...properties }}
                />
              );
            })}
          </ul>
        </TabsContent>
        <TabsContent value="storage">
          {storage.length === 0 && empty}
          <ul>
            {storage.map(({ id, properties }) => (
              <RegistryRow
                key={id}
                id={id}
                name={storageNames.get(id) ?? id}
                description={text(properties, 'purpose')}
                detail={text(properties, 'type')}
                properties={properties}
              />
            ))}
          </ul>
        </TabsContent>
        <TabsContent value="libraries">
          <QueryView
            query={query}
            loading="Reading libraries…"
            failed="The libraries can’t be shown"
          >
            {() =>
              libraries.length === 0 ? (
                empty
              ) : (
                <ul>
                  {libraries.map((library) => (
                    <li
                      key={`${library.category}/${library.name}`}
                      className="border-t py-3 first:border-t-0"
                    >
                      <PublishLibrary library={library} />
                    </li>
                  ))}
                </ul>
              )
            }
          </QueryView>
        </TabsContent>
        <TabsContent value="values" className="space-y-6">
          {allowedValues.length === 0 && empty}
          {allowedValues.map(({ title, values }) => (
            <section key={title}>
              <h2 className="pb-2 text-sm font-medium">{title}</h2>
              <Facts
                items={values.map(({ value, meaning }) => [
                  value,
                  meaning || 'No meaning is given.',
                ])}
              />
            </section>
          ))}
        </TabsContent>
      </Tabs>
    </div>
  );
}

export function RegistryScreen({ workspaceId }: { workspaceId: string }) {
  const query = useRegistry(workspaceId);
  return (
    <QueryView query={query} loading="Reading the registry…" failed="The registry can’t be shown">
      {(registry) => <RegistryContent registry={registry} workspaceId={workspaceId} />}
    </QueryView>
  );
}
