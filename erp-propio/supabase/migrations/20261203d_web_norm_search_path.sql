-- Web nueva: aviso del asesor de seguridad de Supabase ("role mutable search_path").
-- web_norm solo usa lower/translate (pg_catalog); se fija el search_path.
-- Los avisos "SECURITY DEFINER ejecutable por anon" de web_publica_* son INTENCIONADOS:
-- son la única puerta de lectura pública de la web y solo devuelven columnas de
-- v_web_articulo_publico (nada de costes, márgenes, proveedores ni clientes).
alter function public.web_norm(text) set search_path = pg_catalog, public;
