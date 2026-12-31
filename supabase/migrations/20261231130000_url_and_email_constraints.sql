-- Strict database constraints for contact_messages.email and products.image_url.
begin;

alter table public.contact_messages
  drop constraint if exists contact_messages_email_check,
  add constraint contact_messages_email_check check (
    email is null or (
      length(email) <= 200
      and email !~ '[[:cntrl:]]'
      and email ~ '^[^[:space:]@?#&;<>''",:/\\]+@[^[:space:]@?#&;<>''",:/\\]+\.[^[:space:]@?#&;<>''",:/\\]{2,}$'
    )
  );

alter table public.products
  drop constraint if exists products_image_url_check,
  add constraint products_image_url_check check (
    image_url is null or (
      length(image_url) <= 500
      and image_url !~ '[[:space:][:cntrl:]\\]'
      and image_url !~ '\.\.'
      and (
        image_url ~ '^/products/[A-Za-z0-9][A-Za-z0-9._-]*$'
        or image_url ~ '^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?/[A-Za-z0-9._~:/?#\[\]@!$&''()*+,;=%-]+$'
      )
    )
  );

commit;
