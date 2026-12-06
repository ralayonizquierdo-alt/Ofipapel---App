-- Tarifas en la carpeta de red (Rober, 4/12/2026):
-- 1) La tarifa de FABRISA 2027 (reenviada por Administración) salió como «ADMINISTRACION OFIPAPEL TARIFA 95318 FABRISA
--    2026-12-04»: el nombre usaba al remitente interno y la fecha de llegada. Ahora el año sale también del asunto, nunca se
--    usa como proveedor a alguien de @ofipapelsl.com y el nombre del proveedor no se repite.
-- 2) Las tarifas subidas a mano al ERP ya estaban en la carpeta de red (de ahí se suben): no se vuelven a copiar.
-- 3) Copias que sobran: columna copia_retirar. El programa del PC (copiar_correo.py) borra ese fichero SOLO si es idéntico
--    al guardado en el ERP (lo copió él) y avisa. Se usa para las 26 copias de ayer de las tarifas subidas a mano y cuando
--    una tarifa cambia de nombre después de copiada (antes quedaban las dos).
-- La subcarpeta del año (TARIFAS Proveedores\…2026…) la elige el programa del PC.

alter table public.correo_proveedor_documento add column if not exists copia_retirar text;
comment on column public.correo_proveedor_documento.copia_retirar is
  'Rutas (separadas por « | ») de copias en la red que sobran: copiar_correo.py las borra si son idénticas al fichero del ERP.';

create or replace function public.fn_correo_nombre_tarifa() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v_prov text; v_resto text; v_ext text; v_anio text;
begin
  if new.tipo <> 'tarifa' then return new; end if;
  -- Subida a mano: el fichero viene de la carpeta de red; no se copia otra vez.
  if tg_op = 'INSERT' and new.asunto = 'Tarifa subida a mano' and new.copiado_en is null then
    new.copiado_en := now();
    new.copia_ruta := null;
  end if;
  if tg_op = 'UPDATE' and new.nombre_ordenado is not null and old.tipo = 'tarifa' and new.proveedor_codigo is not distinct from old.proveedor_codigo then return new; end if;
  select p.nombre into v_prov from proveedor p where p.codigo = new.proveedor_codigo;
  v_prov := coalesce(v_prov, new.lectura->>'proveedor_nombre',
                     case when coalesce(new.remitente, '') !~* '@ofipapelsl\.com$' then new.remitente_nombre end, 'PROVEEDOR');
  v_prov := regexp_replace(v_prov, '\(.*$', '');
  v_prov := regexp_replace(v_prov, '[,\s]+(S\.?\s?L\.?\s?U?|S\.?\s?A\.?\s?U?|S\.?\s?C\.?|S\.?\s?L\.?\s?L\.?)\.?\s*$', '', 'i');
  v_prov := upper(trim(regexp_replace(regexp_replace(v_prov, '[\\/:*?"<>|]+', ' ', 'g'), '\s+', ' ', 'g')));
  v_prov := left(coalesce(nullif(v_prov, ''), 'PROVEEDOR'), 50);
  v_ext := lower(coalesce(substring(new.adjunto_nombre from '\.([A-Za-z0-9]{2,5})$'), 'pdf'));
  v_resto := regexp_replace(coalesce(new.adjunto_nombre, ''), '\.[A-Za-z0-9]{2,5}$', '');
  v_resto := upper(trim(regexp_replace(regexp_replace(v_resto, '[\\/:*?"<>|_]+', ' ', 'g'), '\s+', ' ', 'g')));
  -- El nombre del proveedor no se repite (ni al principio ni en medio: «95318 FABRISA»).
  v_resto := trim(regexp_replace(replace(' ' || v_resto || ' ', ' ' || v_prov || ' ', ' '), '\s+', ' ', 'g'));
  if v_resto !~ 'TARIF' then v_resto := trim('TARIFA ' || v_resto); end if;
  if v_resto !~ '(19|20)\d\d' then
    -- Año: el del asunto («TARIFA FABRISA 2027»); si no lo dice, la fecha del documento o de llegada.
    v_anio := substring(coalesce(new.asunto, '') from '((?:19|20)\d\d)');
    v_resto := v_resto || ' ' || coalesce(v_anio, to_char(coalesce(new.documento_fecha, (coalesce(new.recibido_en, now()) at time zone 'Atlantic/Canary')::date), 'YYYY-MM-DD'));
  end if;
  new.nombre_ordenado := left(v_prov || ' ' || v_resto, 150) || '.' || v_ext;
  if tg_op = 'UPDATE' and new.nombre_ordenado is distinct from old.nombre_ordenado then
    -- La copia con el nombre viejo sobra: se retira (si es idéntica) y se copia con el nuevo.
    if old.copia_ruta is not null then
      new.copia_retirar := concat_ws(' | ', nullif(old.copia_retirar, ''), old.copia_ruta);
    end if;
    new.copiado_en := null;
    new.copia_ruta := null;
  end if;
  return new;
end $function$;

-- Las copias de ayer de las tarifas subidas a mano sobran (el original está en su carpeta del año).
update public.correo_proveedor_documento
   set copia_retirar = concat_ws(' | ', nullif(copia_retirar, ''), copia_ruta), copia_ruta = null
 where tipo = 'tarifa' and asunto = 'Tarifa subida a mano' and copia_ruta is not null;

-- Las que llegaron por correo y están sueltas en la carpeta de tarifas: se copian otra vez, ya en la subcarpeta del año.
update public.correo_proveedor_documento
   set copia_retirar = concat_ws(' | ', nullif(copia_retirar, ''), copia_ruta), copia_ruta = null, copiado_en = null
 where tipo = 'tarifa' and coalesce(asunto, '') <> 'Tarifa subida a mano' and copia_ruta is not null;
