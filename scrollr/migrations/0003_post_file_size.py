from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("scrollr", "0002_post_description"),
    ]

    operations = [
        migrations.AddField(
            model_name="post",
            name="file_size",
            field=models.BigIntegerField(db_index=True, default=0),
        ),
    ]
