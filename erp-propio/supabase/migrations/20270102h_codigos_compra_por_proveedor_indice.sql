-- Las propuestas de «¿Ya lo tenemos?» y de referencias parecidas leían todos los códigos de compra de todos los proveedores (8 s).
create index if not exists carga_dbf_artprov_prov_idx on public.carga_dbf (gw_t(datos, 'COD_PROV')) where tabla = 'ARTPROV';
