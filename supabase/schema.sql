-- ============================================================
-- Gastos Comunes — Postventa Demo
-- Schema v1
-- ============================================================

-- Tabla 1: Inmobiliarias
create table if not exists inmobiliarias (
  id uuid primary key default gen_random_uuid(),
  nombre_empresa text not null,
  rut_empresa text,
  email_contacto text,
  telefono text,
  plan text check (plan in ('Starter', 'Pro', 'Enterprise')) default 'Starter',
  estado_cuenta text check (estado_cuenta in ('Activa', 'Trial', 'Suspendida', 'Churned')) default 'Trial',
  fecha_inicio date,
  ejecutivo_asignado text,
  notas text,
  created_at timestamptz default now()
);

-- Tabla 2: Viviendas
create table if not exists viviendas (
  id uuid primary key default gen_random_uuid(),
  codigo_vivienda text not null unique,
  proyecto_edificio text,
  direccion text,
  tipo_vivienda text check (tipo_vivienda in ('Departamento', 'Casa', 'Oficina')) default 'Casa',
  fecha_entrega date,
  vence_garantia_estructura date generated always as (fecha_entrega + interval '10 years') stored,
  vence_garantia_terminaciones date generated always as (fecha_entrega + interval '5 years') stored,
  vence_garantia_instalaciones date generated always as (fecha_entrega + interval '3 years') stored,
  inmobiliaria_id uuid references inmobiliarias(id) on delete set null,
  created_at timestamptz default now()
);

-- Tabla 3: Propietarios
create table if not exists propietarios (
  id uuid primary key default gen_random_uuid(),
  nombre_completo text not null,
  rut text,
  email text,
  telefono text,
  canal_ingreso text check (canal_ingreso in ('Chat web', 'App móvil', 'Teléfono', 'Presencial')) default 'Chat web',
  fecha_registro date default current_date,
  vivienda_id uuid references viviendas(id) on delete set null,
  notas text,
  created_at timestamptz default now()
);

-- Tabla 4: Solicitudes de postventa
create table if not exists solicitudes (
  id uuid primary key default gen_random_uuid(),
  titulo text not null,
  estado text check (estado in ('Nueva', 'En revisión', 'Evaluación', 'Resuelta', 'Cerrada')) default 'Nueva',
  resultado_ia text check (resultado_ia in ('Aplica postventa', 'No aplica', 'Requiere evaluación')),
  partida text check (partida in ('Sanitario', 'Pinturas', 'Radier', 'Estructura', 'Eléctrico', 'Grifería', 'Otro')),
  plazo_legal_anos integer,
  prioridad text check (prioridad in ('Alta', 'Media', 'Baja')) default 'Media',
  descripcion_problema text,
  justificacion_legal text,
  mantencion_cchc_realizada boolean default false,
  modificaciones_post_entrega boolean default false,
  propietario_id uuid references propietarios(id) on delete set null,
  vivienda_id uuid references viviendas(id) on delete set null,
  asignado_a text,
  fecha_ingreso timestamptz default now(),
  fecha_visita_tecnica date,
  fecha_cierre date,
  csat integer check (csat between 1 and 5),
  notas_internas text,
  created_at timestamptz default now()
);

-- Habilitar RLS (Row Level Security) en todas las tablas
alter table inmobiliarias enable row level security;
alter table viviendas enable row level security;
alter table propietarios enable row level security;
alter table solicitudes enable row level security;

-- Políticas de acceso público para la demo (sin autenticación)
create policy "acceso público inmobiliarias" on inmobiliarias for all using (true);
create policy "acceso público viviendas" on viviendas for all using (true);
create policy "acceso público propietarios" on propietarios for all using (true);
create policy "acceso público solicitudes" on solicitudes for all using (true);
