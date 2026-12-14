import glob, re, collections, json
def txt(f):
    try: return open(f, errors='ignore').read()
    except Exception: return ''
def prod_body(f):
    t = txt(f)
    i = t.find('#[cfg(test)]')
    return t[:i] if i >= 0 else t
rs_all = sorted(glob.glob('src/**/*.rs', recursive=True))
rs_prod = [f for f in rs_all if 'tests' not in f and '/tests/' not in f and 'mock_upstream' not in f and 'test_support' not in f]
def loc(files, body_only=False):
    n = 0
    for f in files:
        t = prod_body(f) if body_only else txt(f)
        n += t.count('\n') + (1 if t else 0)
    return n
M = {}
M['rust_prod_files'] = len(rs_prod)
M['rust_prod_loc_body'] = loc(rs_prod, True)
M['rust_all_loc'] = loc(rs_all)
# oversized >800 prod body
over = []
for f in rs_prod:
    n = prod_body(f).count('\n') + 1
    if n > 800: over.append((n, f))
M['rust_oversized_gt800'] = sorted(over, reverse=True)
# pub fn concentration
pubfn = {}
for f in rs_prod:
    pubfn[f] = len(re.findall(r'pub(?:\(crate\))?\s+(?:async\s+)?fn\s', prod_body(f)))
M['rust_max_pubfn_file'] = max(pubfn.items(), key=lambda kv: kv[1])
M['rust_files_pubfn_ge20'] = [x for x in pubfn.items() if x[1] >= 20]
# traits
traits = []
for f in rs_prod:
    for m in re.finditer(r'pub\s+trait\s+(\w+)', prod_body(f)):
        traits.append((m.group(1), f))
M['rust_pub_traits'] = traits
M['rust_pub_trait_count'] = len(traits)
# dyn usage
dyn = collections.Counter()
dyn_narrow = 0
NARROW = {'DiscoveryAdapter','ProbeAdapter','EventStreamAdapter','OAuthAdapter','UsageAdapter','ApiKeyAuthAssistAdapter','CredentialPolicyAdapter','EndpointAdapter','BodyAdapter','RequestAuthAdapter','Clock','AlertSink','TelemetrySink','ProviderStore','RouteStore','ApiKeyStore','StreamRunStore'}
for f in rs_prod:
    for m in re.finditer(r'dyn\s+(\w+)', prod_body(f)):
        dyn[m.group(1)] += 1
        if m.group(1) in NARROW: dyn_narrow += 1
M['dyn_counts'] = dict(dyn.most_common())
M['dyn_narrow_total'] = dyn_narrow
M['dyn_provider_adapter'] = dyn.get('ProviderAdapter', 0)
# adapter_id string branches
M['adapter_id_eq_literal'] = sum(len(re.findall(r'adapter_id\s*==\s*"', prod_body(f))) for f in rs_prod)
M['adapter_registry_rows'] = txt('src/provider_adapters/registry/catalog.rs').count('&generic::')  # placeholder refined below
# Table:: outside infra
leak_files = {}
for f in rs_prod:
    if f.startswith('src/infra/'): continue
    n = len(re.findall(r'Table::', prod_body(f)))
    if n: leak_files[f] = n
M['table_leak_files_outside_infra'] = leak_files
M['table_leak_total_outside_infra'] = sum(leak_files.values())
M['table_leak_top'] = sorted(leak_files.items(), key=lambda kv: -kv[1])[:15]
# store trait consumers
for name in ['ProviderStore','RouteStore','ApiKeyStore','StreamRunStore','ComboStore','ProxyStore']:
    files = [f for f in rs_prod if name in prod_body(f)]
    M[f'consumer_{name}'] = files
# AppState / Database dependence
for pat, key in [(r'AppState','appstate_token'),(r'State<AppState>','state_extractor'),(r'\.db\b','dot_db'),(r'\bDatabase\b','database_token'),(r'Instant::now','instant_now'),(r'SystemTime::now','systime_now')]:
    M[key] = {'hits': sum(len(re.findall(pat, prod_body(f))) for f in rs_prod), 'files': sum(1 for f in rs_prod if re.search(pat, prod_body(f)))}
# panicfamily prod body (excl mock/support already excluded)
for pat, key in [(r'\.unwrap\(\)','unwrap_strict'),(r'\.expect\(','expect'),(r'panic!','panic'),(r'todo!','todo'),(r'unimplemented!','unimplemented')]:
    M[key] = sum(len(re.findall(pat, prod_body(f))) for f in rs_prod)
# Clock seam usage
M['clock_trait_files'] = [f for f in rs_prod if 'Arc<dyn Clock>' in prod_body(f) or 'dyn Clock' in prod_body(f)]
M['telemetry_sink_files'] = [f for f in rs_prod if 'TelemetrySink' in prod_body(f)]
# frontend
sv = sorted(glob.glob('web/src/**/*.svelte', recursive=True))
ts = sorted(glob.glob('web/src/**/*.ts', recursive=True))
stores = sorted(glob.glob('web/src/**/*.svelte.ts', recursive=True))
M['web_svelte_files'] = len(sv); M['web_ts_files'] = len(ts); M['web_store_files'] = len(stores)
rows = sorted(((txt(f).count('\n')+1, f) for f in sv), reverse=True)
M['web_svelte_over400'] = [r for r in rows if r[0] > 400]
M['web_svelte_250_400'] = [r for r in rows if 250 < r[0] <= 400]
M['web_svelte_max'] = rows[0] if rows else None
# leaf purity
for pat, key in [(r'fetch\(','leaf_fetch'),(r'\b\w*Api\.','leaf_api'),(r'window\.','leaf_window'),(r'document\.','leaf_document'),(r'export let','legacy_exportlet'),(r'^\s*\$:','legacy_dollarcolon')]:
    M[key] = sum(len(re.findall(pat, txt(f), re.M)) for f in sv)
# props: count fields in interface Props blocks approx per file
bigprops = []
for f in sv:
    t = txt(f)
    for m in re.finditer(r'interface Props\s*\{([^}]*)\}', t):
        fields = len(re.findall(r'^\s*\w+\??\s*:', m.group(1), re.M))
        if fields >= 9: bigprops.append((fields, f))
    for m in re.finditer(r':\s*\{([^}]*\btr\b[^}]*)\}\s*=\s*\$props', t):
        fields = len(re.findall(r'\w+\??\s*:', m.group(1)))
        if fields >= 9: bigprops.append((fields, f))
M['web_components_props_ge9_approx'] = sorted(bigprops, reverse=True)
discarded = []
for f in sv:
    for m in re.finditer(r':\s*_(\w+)', txt(f)):
        discarded.append((f, m.group(1)))
M['web_discarded_props'] = discarded
# store sizes + api singleton imports
M['web_store_max'] = max(((txt(f).count('\n')+1, f) for f in stores), default=None)
M['web_stores_over350'] = [(n,f) for n,f in ((txt(f).count('\n')+1, f) for f in stores) if n > 350]
M['web_store_import_lib_api'] = [f for f in stores if 'lib/api' in txt(f)]
# FeaturePageProps
M['feature_page_props_fields'] = len(re.findall(r'^\s+\w+\??\s*:', txt('web/src/lib/feature-registry.ts'), re.M))
print(json.dumps(M, indent=1, ensure_ascii=False)[:30000])
