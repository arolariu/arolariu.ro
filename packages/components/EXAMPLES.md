# Examples

Complete recipes for `@arolariu/components` 3. Install the package and load its stylesheet first, as the [README](./README.md#installation)
describes. The recipes leave out page layout, so add your own CSS Modules where you need spacing.

Some recipes import packages that your application must add as its own dependencies: `zod` and `@hookform/resolvers` for the form,
`lucide-react` for an icon, and `next` for the sidebar.

For triggers and links that look like buttons, see [Customization](./README.md#customization) in the README.

- [Validated form](#validated-form)
- [Notifications for asynchronous work](#notifications-for-asynchronous-work)
- [Confirmation of a destructive action](#confirmation-of-a-destructive-action)
- [Command palette](#command-palette)
- [Table with row actions](#table-with-row-actions)
- [Localized date picker](#localized-date-picker)
- [Sidebar that remembers its state](#sidebar-that-remembers-its-state)
- [Loading, failure and retry](#loading-failure-and-retry)
- [Theme for one part of a page](#theme-for-one-part-of-a-page)

## Validated form

React Hook Form owns the values, Zod validates them, and `FormControl` connects each control to its label, description and error message.

```tsx
"use client";

import {zodResolver} from "@hookform/resolvers/zod";
import {useForm} from "react-hook-form";
import * as z from "zod";

import {Alert, AlertDescription} from "@arolariu/components/alert";
import {Button} from "@arolariu/components/button";
import {Checkbox} from "@arolariu/components/checkbox";
import {Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage} from "@arolariu/components/form";
import {Input} from "@arolariu/components/input";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@arolariu/components/select";

const inviteSchema = z.object({
  email: z.string().email("Enter a valid email address"),
  role: z.string().min(1, "Select a role"),
  sendCopy: z.boolean(),
});

type InviteValues = z.infer<typeof inviteSchema>;

export function InviteForm({sendInvite}: Readonly<{sendInvite: (values: InviteValues) => Promise<void>}>) {
  const form = useForm<InviteValues>({
    resolver: zodResolver(inviteSchema),
    defaultValues: {email: "", role: "", sendCopy: false},
  });

  async function onSubmit(values: InviteValues): Promise<void> {
    try {
      await sendInvite(values);
      form.reset();
    } catch {
      form.setError("root", {message: "The invitation was not sent. Try again."});
    }
  }

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)}>
        {form.formState.errors.root ? (
          <Alert variant='destructive'>
            <AlertDescription>{form.formState.errors.root.message}</AlertDescription>
          </Alert>
        ) : null}

        <FormField
          control={form.control}
          name='email'
          render={({field}) => (
            <FormItem>
              <FormLabel>Email</FormLabel>
              <FormControl>
                <Input
                  type='email'
                  autoComplete='email'
                  {...field}
                />
              </FormControl>
              <FormDescription>We send the invitation to this address.</FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name='role'
          render={({field}) => (
            <FormItem>
              <FormLabel>Role</FormLabel>
              <Select
                items={{developer: "Developer", designer: "Designer", manager: "Manager"}}
                value={field.value}
                onValueChange={field.onChange}>
                <FormControl>
                  <SelectTrigger>
                    <SelectValue placeholder='Select a role' />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  <SelectItem value='developer'>Developer</SelectItem>
                  <SelectItem value='designer'>Designer</SelectItem>
                  <SelectItem value='manager'>Manager</SelectItem>
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name='sendCopy'
          render={({field}) => (
            <FormItem>
              <FormControl>
                <Checkbox
                  checked={field.value}
                  onCheckedChange={field.onChange}
                />
              </FormControl>
              <FormLabel>Send me a copy</FormLabel>
            </FormItem>
          )}
        />

        <Button
          type='submit'
          disabled={form.formState.isSubmitting}>
          {form.formState.isSubmitting ? "Sending…" : "Send invitation"}
        </Button>
      </form>
    </Form>
  );
}
```

- `Form` is React Hook Form's provider, so you still render the native `<form>`.
- A failure in `sendInvite` becomes a form-level error. React Hook Form clears it on the next submission.
- `items` lets the closed `Select` show the label of the selected value instead of the value itself.

## Notifications for asynchronous work

`toast.promise` shows the loading, success and error notifications for one promise.

```tsx
"use client";

import {useState} from "react";

import {Button} from "@arolariu/components/button";
import {toast, Toaster} from "@arolariu/components/toast";

export function SaveNotification({save}: Readonly<{save: () => Promise<{name: string}>}>) {
  const [failure, setFailure] = useState<string | null>(null);

  async function notifySave(): Promise<void> {
    setFailure(null);
    try {
      await toast.promise(save(), {
        loading: "Saving...",
        success: (result) => ({title: `Saved ${result.name}`, type: "success"}),
        error: (error: unknown) => ({
          title: error instanceof Error ? error.message : "Save failed",
          type: "error",
        }),
      });
    } catch (error: unknown) {
      setFailure(error instanceof Error ? error.message : "Save failed");
    }
  }

  return (
    <Toaster
      timeout={5000}
      limit={3}>
      <Button onClick={() => void notifySave()}>Save</Button>
      {failure !== null && <p>{failure}</p>}
    </Toaster>
  );
}
```

- An application needs one `Toaster`, usually in its root layout. It is here only to keep the recipe complete.
- Without `timeout`, notifications stay until someone closes them.
- `toast.promise` still rejects when the work fails. The recipe repeats the failure on the page, because a notification can disappear before
  someone reads it.

For a single message, call `toast.add({title: "Link copied", type: "success"})`.

## Confirmation of a destructive action

`AlertDialogAction` does not close the dialog, so the recipe decides when to close it.

```tsx
"use client";

import {useState} from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@arolariu/components/alert-dialog";
import {Button} from "@arolariu/components/button";

export function DeleteConfirmation({itemName, onConfirm}: Readonly<{itemName: string; onConfirm: () => void | Promise<void>}>) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  async function confirm(): Promise<void> {
    setPending(true);
    setFailure(null);
    try {
      await onConfirm();
      setOpen(false);
    } catch (error: unknown) {
      setFailure(error instanceof Error && error.message ? error.message : "Could not delete the item. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(nextOpen, details) => {
        if (!nextOpen && pending) details.cancel();
        else {
          setOpen(nextOpen);
          if (nextOpen) setFailure(null);
        }
      }}>
      <AlertDialogTrigger render={<Button variant='destructive' />}>Delete</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {itemName}?</AlertDialogTitle>
          <AlertDialogDescription>This action cannot be undone.</AlertDialogDescription>
        </AlertDialogHeader>
        {failure !== null && <p role='alert'>{failure}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant='destructive'
            disabled={pending}
            aria-busy={pending}
            onClick={() => void confirm()}>
            {pending ? "Deleting..." : "Delete"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
```

- Success closes the dialog. A failure keeps it open and shows the reason.
- While the work is pending, `details.cancel()` stops Escape from closing the dialog.

## Command palette

`CommandDialog` supplies the modal with its title and description. The `Command` inside it owns the search and the selection.

```tsx
"use client";

import {useState} from "react";

import {Button} from "@arolariu/components/button";
import {Command, CommandDialog, CommandEmpty, CommandInput, CommandItem, CommandList} from "@arolariu/components/command";

export function ActionsPalette({onAction}: Readonly<{onAction: (action: string) => void}>) {
  const [open, setOpen] = useState(false);

  function run(action: string): void {
    setOpen(false);
    onAction(action);
  }

  return (
    <>
      <Button onClick={() => setOpen(true)}>Open actions</Button>
      <CommandDialog
        open={open}
        onOpenChange={setOpen}
        title='Actions'
        description='Choose an action'>
        <Command>
          <CommandInput placeholder='Search actions' />
          <CommandList>
            <CommandEmpty>No action found.</CommandEmpty>
            <CommandItem
              value='copy'
              onSelect={run}>
              Copy
            </CommandItem>
            <CommandItem
              value='rename'
              onSelect={run}>
              Rename
            </CommandItem>
          </CommandList>
        </Command>
      </CommandDialog>
    </>
  );
}
```

- Give every item a unique `value` that does not change with the translation.
- The placeholder also names the search field for assistive technology. Pass `aria-label` if you leave it out.

## Table with row actions

```tsx
"use client";

import {MoreHorizontal} from "lucide-react";

import {Button} from "@arolariu/components/button";
import {DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger} from "@arolariu/components/dropdown-menu";
import {Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow} from "@arolariu/components/table";

type Member = Readonly<{id: string; name: string; email: string}>;

export function MembersTable({members, onRemove}: Readonly<{members: readonly Member[]; onRemove: (id: string) => void}>) {
  return (
    <Table containerProps={{role: "region", "aria-labelledby": "members-caption"}}>
      <TableCaption id='members-caption'>Team members</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead scope='col'>Name</TableHead>
          <TableHead scope='col'>Email</TableHead>
          <TableHead scope='col'>Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {members.map((member) => (
          <TableRow key={member.id}>
            <TableCell>{member.name}</TableCell>
            <TableCell>{member.email}</TableCell>
            <TableCell>
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant='ghost'
                      size='icon'
                      aria-label={`Actions for ${member.name}`}
                    />
                  }>
                  <MoreHorizontal aria-hidden='true' />
                </DropdownMenuTrigger>
                <DropdownMenuContent align='end'>
                  <DropdownMenuItem
                    variant='destructive'
                    onClick={() => onRemove(member.id)}>
                    Remove
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
```

- The scroll container of a `Table` is a tab stop, so that keyboard users can scroll a wide table. `containerProps` names it after the
  caption.
- The trigger shows only an icon, so each row gives it a different `aria-label`.

## Localized date picker

```tsx
"use client";

import {useId, useState} from "react";

import {Button} from "@arolariu/components/button";
import {Calendar} from "@arolariu/components/calendar";
import {ro} from "@arolariu/components/calendar-locales";
import {Popover, PopoverContent, PopoverTrigger} from "@arolariu/components/popover";

export function DeliveryDatePicker() {
  const [date, setDate] = useState<Date | undefined>();
  const labelId = useId();
  const triggerId = useId();

  return (
    <>
      <span id={labelId}>Data livrării</span>
      <Popover>
        <PopoverTrigger
          id={triggerId}
          aria-labelledby={`${labelId} ${triggerId}`}
          render={<Button variant='outline' />}>
          {date ? date.toLocaleDateString("ro-RO", {dateStyle: "long"}) : "Alege o dată"}
        </PopoverTrigger>
        <PopoverContent
          align='start'
          aria-labelledby={labelId}>
          <Calendar
            mode='single'
            selected={date}
            onSelect={setDate}
            locale={ro}
            autoFocus
          />
        </PopoverContent>
      </Popover>
    </>
  );
}
```

- `locale` translates the dates, the navigation and the day names. Without it, the calendar uses `en-US`.
- The trigger's name combines the visible label with the selected date.

## Sidebar that remembers its state

`SidebarProvider` writes the `sidebar_state` cookie each time the desktop sidebar opens or closes, but it never reads the cookie. This
Next.js layout reads it on the server, so the first render already has the right state:

```tsx
// app/(app)/layout.tsx
import {cookies} from "next/headers";

import {SidebarInset, SidebarProvider, SidebarTrigger} from "@arolariu/components/sidebar";
import {AppSidebar} from "./app-sidebar";

export default async function AppLayout({children}: Readonly<{children: React.ReactNode}>) {
  const defaultOpen = (await cookies()).get("sidebar_state")?.value !== "false";

  return (
    <SidebarProvider defaultOpen={defaultOpen}>
      <AppSidebar />
      <SidebarInset>
        <SidebarTrigger />
        {children}
      </SidebarInset>
    </SidebarProvider>
  );
}
```

```tsx
// app/(app)/app-sidebar.tsx
"use client";

import {usePathname} from "next/navigation";

import {Collapsible, CollapsibleContent, CollapsibleTrigger} from "@arolariu/components/collapsible";
import {
  Sidebar,
  SidebarContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from "@arolariu/components/sidebar";

const teamPages = [
  {title: "Members", href: "/team/members"},
  {title: "Roles", href: "/team/roles"},
];

export function AppSidebar() {
  const pathname = usePathname();
  const inTeam = pathname.startsWith("/team/");

  return (
    <Sidebar>
      <SidebarContent>
        <nav aria-label='Application'>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                isActive={pathname === "/dashboard"}
                render={<a href='/dashboard' />}>
                Dashboard
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <Collapsible defaultOpen={inTeam}>
                {/* This trigger opens a section. It is not a page, so it must not have aria-current="page". */}
                <CollapsibleTrigger
                  render={
                    <SidebarMenuButton
                      isActive={inTeam}
                      aria-current={undefined}
                    />
                  }>
                  Team
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <SidebarMenuSub>
                    {teamPages.map((page) => (
                      <SidebarMenuSubItem key={page.href}>
                        <SidebarMenuSubButton
                          href={page.href}
                          isActive={pathname === page.href}>
                          {page.title}
                        </SidebarMenuSubButton>
                      </SidebarMenuSubItem>
                    ))}
                  </SidebarMenuSub>
                </CollapsibleContent>
              </Collapsible>
            </SidebarMenuItem>
          </SidebarMenu>
        </nav>
      </SidebarContent>
    </Sidebar>
  );
}
```

- `isActive` also sets `aria-current="page"`.
- To navigate without a page load, render the router's link: `<SidebarMenuButton nativeButton={false} render={<Link href='/dashboard' />}>`.
- Ctrl+B and Cmd+B toggle the sidebar. [ACCESSIBILITY.md](./ACCESSIBILITY.md#responsibility-boundaries) explains how an editor on the same
  page keeps that shortcut.
- Pass `persistState={false}` when you store the state yourself.

## Loading, failure and retry

`AsyncBoundary` combines `Suspense` with an error boundary. It shows the content, the loading state or the failure.

```tsx
"use client";

import {use, useState} from "react";

import {Alert, AlertAction, AlertDescription, AlertTitle} from "@arolariu/components/alert";
import {AsyncBoundary} from "@arolariu/components/async-boundary";
import {Button} from "@arolariu/components/button";

type Profile = Readonly<{name: string; email: string}>;

function ProfileDetails({resource}: Readonly<{resource: Promise<Profile>}>) {
  const profile = use(resource);

  return (
    <p>
      {profile.name}, {profile.email}
    </p>
  );
}

export function ProfilePanel({
  initialProfile,
  reloadProfile,
}: Readonly<{
  initialProfile: Promise<Profile>;
  reloadProfile: () => Promise<Profile>;
}>) {
  const [resource, setResource] = useState(initialProfile);

  return (
    <AsyncBoundary
      loadingLabel='Loading the profile'
      fallback={(error, reset) => (
        <Alert variant='destructive'>
          <AlertTitle>The profile did not load</AlertTitle>
          <AlertDescription>{error.message}</AlertDescription>
          <AlertAction>
            <Button
              variant='outline'
              size='sm'
              onClick={() => {
                setResource(reloadProfile());
                reset();
              }}>
              Retry
            </Button>
          </AlertAction>
        </Alert>
      )}>
      <ProfileDetails resource={resource} />
    </AsyncBoundary>
  );
}
```

- Start the first request in a Server Component or an event handler and pass its promise down. A promise created during rendering never
  settles, because every render replaces it.
- Retry replaces the promise first and then resets the boundary.
- The default loading state is a spinner plus a status region that announces `loadingLabel`. If you pass your own `loadingFallback`,
  announce the loading yourself.

## Theme for one part of a page

Set the tokens on a class to theme only what is inside it.

```css
/* brand.module.css */
.brand {
  --ac-primary: oklch(0.5 0.18 258);
  --ac-primary-foreground: oklch(0.98 0.009 258);
  --ac-primary-emphasis: oklch(0.5 0.18 258);
  --ac-secondary: oklch(0.95 0.02 286);
  --ac-background: oklch(0.99 0 0);
  --ac-radius-md: 0.75rem;
}

.brand[data-theme="dark"] {
  --ac-background: oklch(0.17 0.01 286);
  --ac-foreground: oklch(0.98 0 0);
  --ac-card: oklch(0.2 0.01 286);
  --ac-secondary: oklch(0.27 0.01 286);
  --ac-primary-emphasis: oklch(0.72 0.14 258);
}
```

```tsx
import {Button} from "@arolariu/components/button";
import {Card, CardContent, CardHeader, CardTitle} from "@arolariu/components/card";
import styles from "./brand.module.css";

export function BrandPreview() {
  return (
    <section
      className={styles.brand}
      data-theme='dark'>
      <Card>
        <CardHeader>
          <CardTitle>Brand preview</CardTitle>
        </CardHeader>
        <CardContent>
          <Button>Continue</Button>
        </CardContent>
      </Card>
    </section>
  );
}
```

- The `.brand` values also apply when the section is dark, so the dark rule sets each of them that needs another value.
- Dialogs, menus and other popups render at the end of `<body>`. They are outside the section and keep the theme of the page.

[Theming](./README.md#theming) in the README lists the tokens and the contrast that `--ac-primary-emphasis` needs.
