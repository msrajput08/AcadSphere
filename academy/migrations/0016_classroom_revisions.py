import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('academy', '0015_account_mail'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name='ReviewDraft',
            fields=[
                ('submission', models.OneToOneField(on_delete=django.db.models.deletion.CASCADE, primary_key=True, serialize=False, to='academy.submission')),
                ('content', models.JSONField()),
                ('updated', models.DateTimeField(auto_now=True)),
            ],
        ),
        migrations.AddField(
            model_name='submission',
            name='notes',
            field=models.JSONField(default=list),
        ),
        migrations.AddField(
            model_name='submission',
            name='receipt',
            field=models.UUIDField(editable=False, null=True),
        ),
        migrations.AddField(
            model_name='submission',
            name='review_version',
            field=models.PositiveIntegerField(default=1),
        ),
        migrations.AddField(
            model_name='submission',
            name='source_id',
            field=models.UUIDField(editable=False, null=True),
        ),
        migrations.AddField(
            model_name='submission',
            name='source_revision',
            field=models.PositiveIntegerField(editable=False, null=True),
        ),
        migrations.AddField(
            model_name='task',
            name='version',
            field=models.PositiveIntegerField(default=1),
        ),
        migrations.AddConstraint(
            model_name='submission',
            constraint=models.UniqueConstraint(fields=('task', 'user', 'receipt'), name='unique_submission_receipt'),
        ),
    ]
