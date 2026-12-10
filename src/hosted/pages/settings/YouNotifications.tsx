import { DailyCheckinGroup } from '../../components/DailyCheckinGroup';
import { AccountantMessageMutes } from '../../components/AccountantMessageMutes';
import { MailPrefsGroup } from '../../components/MailPrefsGroup';
import { PhoneRemindersGroup } from '../../components/PhoneRemindersGroup';

/**
 * You › Notifications (MUT-615, epic MUT-601): the person's mail switches in one place. The Email group is here; the
 * Phone reminders group joins it with MUT-604 (after the wireframe pick) and the Daily check-in group with MUT-1004.
 */
export function YouNotifications() {
  return (
    <>
      <PhoneRemindersGroup />
      <MailPrefsGroup />
      <AccountantMessageMutes />
      <DailyCheckinGroup />
    </>
  );
}
