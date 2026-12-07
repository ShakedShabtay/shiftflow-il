CREATE TABLE IF NOT EXISTS public.shift_swap_offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id UUID NOT NULL REFERENCES public.assignments(id) ON DELETE CASCADE,
  offered_to_employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'PENDING',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(assignment_id, offered_to_employee_id)
);

CREATE INDEX IF NOT EXISTS idx_swap_offers_employee_status
  ON public.shift_swap_offers (offered_to_employee_id, status);

ALTER TABLE public.shift_swap_offers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shift_swap_offers FROM anon, authenticated;
GRANT ALL ON public.shift_swap_offers TO service_role;
