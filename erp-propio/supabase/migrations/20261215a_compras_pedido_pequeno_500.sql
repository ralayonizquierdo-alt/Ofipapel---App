-- Gestor de Pedidos 2.0: las propuestas de menos de 500 € (antes 300 €) van a «Pueden esperar» (Rober, 15/12/2026).
-- Las que traen una petición de cliente siguen saliendo en «Para decidir».
update public.parametro set valor = '500'::jsonb where clave = 'compras.pedido_pequeno';
