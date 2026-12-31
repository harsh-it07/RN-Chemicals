-- Deleting a product sets quote_items.product_id to null. The rate lock must not block that.
create or replace function lock_quote_items() returns trigger language plpgsql as $$
begin
  if (new.quantity, new.base_rate, new.gst_percent, new.requested_rate, new.final_negotiated_rate)
     is distinct from (old.quantity, old.base_rate, old.gst_percent, old.requested_rate, old.final_negotiated_rate)
     and exists (select 1 from public.quotes where id = old.quote_id and status in ('accepted','dispatched')) then
    raise exception 'Rates are locked after the customer accepts';
  end if;
  return new;
end $$;
