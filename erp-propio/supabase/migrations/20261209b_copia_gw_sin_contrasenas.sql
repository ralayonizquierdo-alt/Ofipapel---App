-- La copia de GeminisWin (carga_dbf) deja de guardar contraseñas (Rober, 6/12/2026: «si afecta a la seguridad, bórrala»).
--
-- Traía dos campos que nadie usa en el ERP ni en la web:
--   · CLIENTES.WEBPASSW: contraseña web del cliente, cifrado antiguo (MD5 sin sal) y casi todas iguales (5.068 de 5.130).
--   · OFICINA.EMLPASSW: contraseña del correo de cada tienda (3).
-- Se borran de las filas que ya hay y un disparador los quita a la entrada, llegue la fila por el espejo
-- (espejo-gw-ingesta) o por cargar_dbf_lote. GeminisWin no se toca: allí siguen como estaban.
-- Las cuentas de la web nueva no usarán nunca esas contraseñas: cada cliente creará la suya.

create or replace function public.fn_carga_dbf_sin_contrasenas()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  if new.datos is not null then
    new.datos := new.datos - 'WEBPASSW' - 'EMLPASSW';
  end if;
  return new;
end $$;
revoke all on function public.fn_carga_dbf_sin_contrasenas() from public, anon, authenticated;

drop trigger if exists trg_carga_dbf_sin_contrasenas on public.carga_dbf;
create trigger trg_carga_dbf_sin_contrasenas before insert or update of datos on public.carga_dbf
  for each row execute function public.fn_carga_dbf_sin_contrasenas();

update public.carga_dbf set datos = datos - 'WEBPASSW' - 'EMLPASSW'
 where datos ? 'WEBPASSW' or datos ? 'EMLPASSW';
