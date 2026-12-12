import { useState } from 'react';
import { useForm, SubmitHandler } from 'react-hook-form';
import { MapPin, Phone, Mail, Clock, MessageSquare } from 'lucide-react';
import { motion } from 'framer-motion';
import { Input, Textarea, Select, Button, Spinner } from '@/components/ui';
import { Reveal, StaggerGroup, StaggerItem } from '@/components/shared/Motion';
import { websiteApi } from '@/services/websiteApi';
import { useToast } from '@/components/ui';

interface FormValues {
  name: string;
  email: string;
  phone?: string;
  subject: string;
  message: string;
}

export function ContactPage() {
  const toast = useToast();
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);

  const {
    register, handleSubmit, reset, formState: { errors },
  } = useForm<FormValues>();

  const onSubmit: SubmitHandler<FormValues> = async (data) => {
    setSubmitting(true);
    try {
      await websiteApi.submitInquiry({
        name: data.name,
        email: data.email,
        phone: data.phone,
        type: 'general',
        message: `Subject: ${data.subject}\n\n${data.message}`,
      });
      setSent(true);
      reset();
      toast.push('Message sent — we will reply within one working day.', 'success');
    } catch {
      toast.push('Message could not be sent. Please try again.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-20">
      <Reveal className="text-center max-w-xl mx-auto mb-12">
        <p className="text-xs font-semibold uppercase tracking-[0.25em] text-terra-500 mb-3">Contact Us</p>
        <h1 className="font-display text-display-lg font-semibold text-charcoal">We'd love to hear from you</h1>
        <p className="mt-5 text-charcoal-muted leading-relaxed">
          Questions about products, custom cakes or large orders — send a message or visit the Café counter.
        </p>
      </Reveal>

      <div className="grid lg:grid-cols-5 gap-8">
        <StaggerGroup className="lg:col-span-2 space-y-4">
          {[
            { icon: <MapPin className="w-5 h-5" />, title: 'Visit', body: 'Bakery & Café — exact address shared on request while premises signage is being updated.' },
            { icon: <Phone className="w-5 h-5" />, title: 'Call', body: '+234 000 000 0000', href: 'tel:+2340000000000' },
            { icon: <Mail className="w-5 h-5" />, title: 'Email', body: 'hello@seasoncake.example', href: 'mailto:hello@seasoncake.example' },
            { icon: <Clock className="w-5 h-5" />, title: 'Opening hours', body: 'Mon–Sat 8:00–19:00 · Sun 12:00–18:00' },
          ].map((c) => (
            <StaggerItem key={c.title}>
              <div className="flex gap-4 bg-white rounded-card border border-beige-200 p-5 shadow-soft">
                <span className="w-10 h-10 shrink-0 rounded-full bg-green-50 text-green-700 flex items-center justify-center">{c.icon}</span>
                <div>
                  <h2 className="font-medium text-charcoal">{c.title}</h2>
                  {c.href ? (
                    <a href={c.href} className="text-sm text-charcoal-muted hover:text-green-700 transition-colors">{c.body}</a>
                  ) : (
                    <p className="text-sm text-charcoal-muted mt-0.5 leading-relaxed">{c.body}</p>
                  )}
                </div>
              </div>
            </StaggerItem>
          ))}
        </StaggerGroup>

        <div className="lg:col-span-3">
          {sent ? (
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="bg-white rounded-2xl border border-green-200 shadow-soft p-10 text-center h-full flex flex-col items-center justify-center"
            >
              <div className="w-14 h-14 rounded-full bg-green-50 flex items-center justify-center mb-4 text-green-700">
                <MessageSquare className="w-7 h-7" />
              </div>
              <h2 className="font-display text-2xl font-semibold text-charcoal">Message sent</h2>
              <p className="mt-3 text-charcoal-muted text-sm max-w-sm">
                Thank you for reaching out. We reply to every message within one working day.
              </p>
              <Button variant="outline" className="mt-6" onClick={() => setSent(false)}>Send another message</Button>
            </motion.div>
          ) : (
            <motion.form
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              onSubmit={handleSubmit(onSubmit)} className="bg-white rounded-2xl border border-beige-200 shadow-soft p-6 sm:p-10 space-y-5">
              <div className="grid sm:grid-cols-2 gap-5">
                <Input label="Your name *" error={errors.name?.message} {...register('name', { required: 'Please tell us your name' })} placeholder="Full name" />
                <Input
                  label="Email *"
                  type="email"
                  error={errors.email?.message}
                  {...register('email', {
                    required: 'We need an email to reply',
                    pattern: { value: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, message: 'Enter a valid email address' },
                  })}
                  placeholder="you@example.com"
                />
              </div>
              <div className="grid sm:grid-cols-2 gap-5">
                <Input label="Phone (optional)" {...register('phone')} placeholder="+234 ..." />
                <Select label="Subject *" {...register('subject', { required: true })}>
                  <option value="general">General enquiry</option>
                  <option value="products">About a product</option>
                  <option value="custom">Custom cake</option>
                  <option value="bulk">Bulk / organizational order</option>
                  <option value="feedback">Feedback</option>
                </Select>
              </div>
              <Textarea
                label="Message *"
                rows={6}
                error={errors.message?.message}
                {...register('message', {
                  required: 'Please write your message',
                  minLength: { value: 10, message: 'Message must be at least 10 characters' },
                })}
                placeholder="How can we help?"
              />
              <Button type="submit" size="lg" disabled={submitting} icon={submitting ? <Spinner className="w-4 h-4" /> : undefined}>
                {submitting ? 'Sending…' : 'Send Message'}
              </Button>
            </motion.form>
          )}
        </div>
      </div>
    </div>
  );
}
