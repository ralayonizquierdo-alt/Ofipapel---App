-- Descubrimiento de ContaNet en SOLO LECTURA (nota 614 del Sr. Puente, 16/12/2026).
-- Solo lee metadatos del catálogo de SQL Server: nombres de bases, tablas, columnas, claves y nº de filas.
-- No lee datos de las tablas, no escribe nada, no abre transacciones. Lo lanza descubrir_contanet.bat.
set nocount on;
set transaction isolation level read uncommitted;

print '=== SERVIDOR ===';
select @@servername servidor, @@version version, suser_sname() usuario,
       is_srvrolemember('sysadmin') es_sysadmin, getdate() fecha;

print '=== BASES ===';
select name, database_id, state_desc, recovery_model_desc, compatibility_level, create_date,
       has_dbaccess(name) tengo_acceso
from sys.databases order by database_id;

declare @db sysname, @sql nvarchar(max);
declare c cursor local fast_forward for
  select name from sys.databases where database_id > 4 and state_desc = 'ONLINE' and has_dbaccess(name) = 1 order by name;
open c; fetch next from c into @db;
while @@fetch_status = 0
begin
  print '';
  print '##################### BASE ' + @db + ' #####################';
  set @sql = N'use ' + quotename(@db) + N';
  print ''--- TABLAS (filas, fecha de modificación del esquema) ---'';
  select s.name esquema, t.name tabla, sum(case when p.index_id in (0,1) then p.rows else 0 end) filas, t.create_date, t.modify_date
    from sys.tables t join sys.schemas s on s.schema_id = t.schema_id join sys.partitions p on p.object_id = t.object_id
   group by s.name, t.name, t.create_date, t.modify_date order by filas desc, tabla;
  print ''--- COLUMNAS ---'';
  select object_schema_name(c.object_id) esquema, object_name(c.object_id) tabla, c.column_id, c.name columna,
         type_name(c.user_type_id) tipo, c.max_length, c.precision, c.scale, c.is_nullable, c.is_identity, c.is_computed
    from sys.columns c join sys.tables t on t.object_id = c.object_id order by 2, 3;
  print ''--- CLAVES PRIMARIAS Y ÚNICAS ---'';
  select object_name(i.object_id) tabla, i.name indice, i.is_primary_key, i.is_unique,
         stuff((select '','' + col_name(ic.object_id, ic.column_id) from sys.index_columns ic
                 where ic.object_id = i.object_id and ic.index_id = i.index_id and ic.is_included_column = 0
                 order by ic.key_ordinal for xml path('''')), 1, 1, '''') columnas
    from sys.indexes i join sys.tables t on t.object_id = i.object_id
   where i.is_primary_key = 1 or i.is_unique = 1 order by 1, 2;
  print ''--- CLAVES AJENAS ---'';
  select object_name(f.parent_object_id) tabla, f.name, object_name(f.referenced_object_id) referencia
    from sys.foreign_keys f order by 1, 2;
  print ''--- COLUMNAS ROWVERSION / FECHAS (para detectar cambios) ---'';
  select object_name(c.object_id) tabla, c.name columna, type_name(c.user_type_id) tipo
    from sys.columns c join sys.tables t on t.object_id = c.object_id
   where type_name(c.user_type_id) in (''timestamp'',''rowversion'',''datetime'',''datetime2'',''smalldatetime'',''date'')
   order by 1, 2;
  print ''--- CHANGE TRACKING ---'';
  select db_name() base, is_auto_cleanup_on, retention_period, retention_period_units_desc
    from sys.change_tracking_databases where database_id = db_id();
  print ''--- PERMISOS DEL USUARIO EN ESTA BASE ---'';
  select permission_name from fn_my_permissions(null, ''DATABASE'') order by 1;';
  exec sp_executesql @sql;
  fetch next from c into @db;
end
close c; deallocate c;

print '';
print '=== BASES SIN ACCESO CON ESTE USUARIO ===';
select name from sys.databases where database_id > 4 and has_dbaccess(name) = 0;
