import os.path


def get_resource(filename):
    # pkg_resources extracts files from a zipped egg to a real path, which the
    # web server needs; newer Deluge (no pkg_resources) unpacks eggs itself.
    try:
        from pkg_resources import resource_filename

        return resource_filename(__package__, os.path.join('data', filename))
    except ImportError:
        from importlib.resources import files

        return str(files(__package__) / 'data' / filename)
